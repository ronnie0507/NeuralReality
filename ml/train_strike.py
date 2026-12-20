"""Train the optional low-latency public-data preset. See public/strike-model/NOTICE.md for attribution."""
import csv
import hashlib
import json
import shutil
from datetime import datetime, timezone
from urllib.request import urlretrieve

import numpy as np
import onnx
import onnxruntime as ort
import torch
from torch import nn

from dataset import ROOT, SCHEMA, CLASSES
from model import GestureLSTM, Probabilities
from train import write

CACHE = ROOT / "ml/data/strike"
XR = "https://huggingface.co/datasets/travis-moore/egocentric-xr-hand-gestures/resolve/f39772def12b8817e23c495a35c0b20ce985da0f/data/"
HAGRID = ("https://raw.githubusercontent.com/AbdelazizAhmed1811/"
          "Hand-Gesture-Classification-Using-MediaPipe-Landmarks-from-the-HaGRID-Dataset/main/hand_landmarks_data.csv")
STATIC = {"palm": "open_palm", "stop": "open_palm", "one": "point", "fist": "fist",
          "ok": "pinch", "rock": "neutral", "peace": "neutral", "like": "neutral"}
DYNAMIC = {"pinch": "pinch", "open_palm": "open_palm", "point": "point",
           "fist": "fist", "rock": "neutral", "peace": "neutral"}
WINDOW = 3


def source(name, url, sha):
    path = CACHE / name
    if not path.exists():
        urlretrieve(url, path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        raise ValueError(f"Unexpected contents of {path}")
    return path


def read_data():
    CACHE.mkdir(parents=True, exist_ok=True)
    poses = source("hagrid.csv", HAGRID, "bde272ef30260af8d403c845e9df1e35a786594ae89a773c86546b7ea89c581f")
    metadata = source("metadata.csv", XR+"metadata.csv", "947ece2880fbc572a47a9d57e4b476cb0e9adae3bc333fe0c2c0fd1edcbed7b5")
    motion = source("mediapipe_keypoints.jsonl", XR+"mediapipe_keypoints.jsonl",
                    "8a0f4fed72d847ae750028242c61c06c267c3f8ec617b91a8a3f63055eebfeb1")
    # HaGRID's CSV contains pixel xy. Use xy only so we can share the same
    # rotation- and reflection-invariant distances with browser landmarks.
    stills = {}
    with poses.open() as f:
        for row in csv.reader(f):
            if row[-1] in STATIC:
                xy = np.asarray(row[:-1], dtype=np.float32).reshape(21, 3)[:, :2]
                if np.linalg.norm(xy[9]-xy[0]) > 5:
                    stills[xy.tobytes()] = (xy, CLASSES[STATIC[row[-1]]])
    # Each side is a separate hand track. Drop ambiguous tracks and breaks.
    # A pinch prompt includes the non-pinching hand and gaps between clicks.
    clips, tracks = [], {}
    with metadata.open() as meta, motion.open() as stream:
        for row, line in zip(csv.DictReader(meta), stream, strict=True):
            frame = json.loads(line)
            assert row["file_name"] == frame["file_name"]
            label = row["label"]
            current = {}
            if label in DYNAMIC:
                hands = sorted((np.array(h["landmarks"], dtype=np.float32)[:, :2]
                                for h in frame["hands"]), key=lambda p: p[0, 0])
                for xy in hands:
                    side = xy[0, 0] > .5
                    xy[:, 1] *= 9/16
                    scale = np.linalg.norm(xy[9]-xy[0])
                    if scale < .02 or (label == "pinch" and np.linalg.norm(xy[4]-xy[8]) > .32*scale):
                        continue
                    key = (side, label)
                    track = tracks.get(key, [])
                    if track and np.linalg.norm(track[-1][0]-xy[0]) > .07:
                        track = []
                    track.append(xy)
                    if len(track) == WINDOW:
                        clips.append((track, CLASSES[DYNAMIC[label]]))
                    else:
                        current[key] = track
            tracks = current

    def tensors(pairs):
        x, y = zip(*pairs)
        return torch.tensor(np.asarray(x)), torch.tensor(y)
    x, y = tensors(stills.values())
    return x.unsqueeze(1), y, *tensors(clips)


# 67 distances to tips, wrist and knuckles. Reuse the project's two-layer
# GestureLSTM. No absolute screen position or handedness enters the classifier.
pairs = [(i, j) for i in [0, 4, 8] for j in range(1, 21) if j != i]
pairs += [(i, i+3) for i in (5, 9, 13, 17)] + [(9, j) for j in (5, 13, 17, 12, 20)]
A, B = (torch.tensor(x) for x in zip(*pairs))


def distances(x):
    scale = torch.linalg.vector_norm(x[:, :, 9]-x[:, :, 0], dim=-1, keepdim=True).clamp_min(1e-6)
    return torch.linalg.vector_norm(x[:, :, A]-x[:, :, B], dim=-1) / scale


class Strike(nn.Module):
    def __init__(self, network):
        super().__init__()
        self.network = network
        # Keep the seven-slot application contract. There are no labelled swipes.
        self.register_buffer("mask", torch.tensor([0., 0., 0., 0., -1000., -1000., 0.]))
        self.register_buffer("aspect", torch.tensor([1., 9/16]))

    def forward(self, frames):
        xy = frames[:, :, :63].reshape(-1, WINDOW, 21, 3)[:, :, :, :2]
        return self.network(distances(xy*self.aspect)) + self.mask


def expose_embedding(path):
    """Allow the browser to fine-tune the shooting head without exporting clips."""
    model = onnx.load(path)
    linear = [n for n in model.graph.node if n.op_type == "Gemm"][-1]
    model.graph.node.append(onnx.helper.make_node("Identity", [linear.input[0]], ["embedding"]))
    model.graph.output.append(onnx.helper.make_tensor_value_info("embedding", onnx.TensorProto.FLOAT, [1, 32]))
    onnx.checker.check_model(model)
    onnx.save(model, path)


def main():
    torch.manual_seed(42)
    torch.set_num_threads(2)
    x, y, clips, targets = read_data()
    print("Photos", y.bincount().tolist(), "non-overlapping XR windows", targets.bincount().tolist())
    # Independent still-image supervision, plus genuine adjacent-frame sequences.
    # No subject identifiers in CSV, so validation is a diagnostic only.
    order = torch.randperm(len(y))
    valid, training = order[:len(y)//6], order[len(y)//6:]
    features = distances(x)
    temporal = distances(clips)
    model = GestureLSTM(features[training].mean((0, 1)), features[training].std((0, 1)).clamp_min(.04))
    opt = torch.optim.AdamW(model.parameters(), lr=.003)
    loss = nn.CrossEntropyLoss()
    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    run = ROOT / "ml/runs" / run_id
    run.mkdir(parents=True)
    best, history = float("inf"), []
    for epoch in range(24):
        model.train()
        batches = [(features[i], y[i]) for i in training[torch.randperm(len(training))].split(128)]
        batches += [(temporal[i], targets[i]) for i in torch.randperm(len(clips)).split(32)]
        for k in torch.randperm(len(batches)):
            batch, labels = batches[k]
            opt.zero_grad()
            objective = loss(model(batch), labels)
            objective.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.)
            opt.step()
        with torch.no_grad():
            model.eval()
            out = model(features[valid])
            vl = loss(out, y[valid]).item()
            accuracy = (out.argmax(1) == y[valid]).float().mean().item()
            history.append(dict(epoch=epoch+1, validationImageLoss=vl, validationImageAccuracy=accuracy))
            if vl < best:
                best = vl
                torch.save(model.state_dict(), run/"best.pt")
    write(run/"history.json", history)
    model.load_state_dict(torch.load(run/"best.pt", weights_only=True))
    graph = Probabilities(Strike(model)).eval()
    # Round-trip real ordered landmark windows through the browser input contract.
    check = torch.zeros(len(clips), WINDOW, 67)
    check[:, :, :63].view(len(clips), WINDOW, 21, 3)[:, :, :, :2] = clips / torch.tensor([1., 9/16])
    with torch.no_grad():
        expected = graph(check).numpy()
    path = run/"strike.onnx"
    torch.onnx.export(graph, check[:1], str(path), input_names=["frames"], output_names=["probabilities"],
                      opset_version=17, dynamo=False)
    expose_embedding(path)
    runtime = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    actual = np.concatenate([runtime.run(None, {"frames": c[None].numpy()})[0] for c in check])
    np.testing.assert_allclose(expected, actual, rtol=1e-4, atol=1e-5)
    np.testing.assert_array_equal(expected.argmax(1), actual.argmax(1))
    counts = lambda labels: {k:int((labels == i).sum()) for k,i in CLASSES.items() if (labels == i).any()}
    report = dict(run=run_id, schema=SCHEMA, starter=True, pilot=True, window=WINDOW,
                  parameters=sum(p.numel() for p in model.parameters()), trainingImages=counts(y[training]),
                  validationImages=counts(y[valid]), trainingWindows=counts(targets),
                  onnxMaxError=float(np.abs(expected-actual).max()))
    write(run/"evaluation.json", report)
    public = ROOT/"public"/"strike-model"
    public.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, public/f"{run_id}.onnx")
    write(public/"manifest.tmp", report)
    (public/"manifest.tmp").replace(public/"manifest.json")
    print("Image-only validation", min(history, key=lambda h:h["validationImageLoss"]))
    print("Published", run_id, "max ONNX difference", report["onnxMaxError"])


if __name__ == "__main__":
    main()
