"""Train, evaluate once on held-out sessions, and publish only a verified ONNX model."""
import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import random
import shutil

import numpy as np
from dataset import ROOT, SCHEMA, LABELS, CLASSES, load, split


def write(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False), encoding="utf8")


def metrics(actual, predicted):
    matrix = np.zeros((len(LABELS), len(LABELS)), dtype=int)
    np.add.at(matrix, (actual, predicted), 1)
    per_class = {}
    for i, label in enumerate(LABELS):
        support = int(matrix[i].sum())
        tp = int(matrix[i, i])
        p = tp / max(int(matrix[:, i].sum()), 1)
        r = tp / support
        per_class[label] = dict(precision=p, recall=r, f1=2*p*r/(p+r) if p+r else 0, support=support)
    mistakes = matrix.copy()
    np.fill_diagonal(mistakes, 0)
    worst = [f"{LABELS[i]} → {LABELS[j]} ({matrix[i,j]})"
             for i, j in zip(*np.where(mistakes == mistakes.max()))] if mistakes.any() else []
    return dict(accuracy=float(matrix.trace()/matrix.sum()), perClass=per_class,
                confusion=matrix.tolist(), mostConfused=worst)


def plot(history, path):
    import matplotlib
    matplotlib.use("Agg")
    from matplotlib import pyplot as plt
    fig, axes = plt.subplots(1, 2, figsize=(10, 4))
    for ax, metric in zip(axes, ("Loss", "Accuracy")):
        for phase in ("train", "validation"):
            ax.plot(range(1, len(history)+1), [e[phase+metric] for e in history], label=phase)
        ax.set(xlabel="Epoch", ylabel=metric)
        ax.legend()
    fig.tight_layout()
    fig.savefig(path)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("files", nargs="*", type=Path)
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--lr", type=float, default=.001)
    parser.add_argument("--patience", type=int, default=10)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if min(args.epochs, args.batch_size, args.patience, args.lr) <= 0:
        parser.error("Training parameters must be positive")
    x, y, records, report = load(args.files or sorted((ROOT/"ml/data").glob("*.json")))
    print(json.dumps(report))
    try:
        parts = split(records, args.seed)
    except ValueError as error:
        raise SystemExit(f"Training skipped. {error}")
    import torch
    from model import GestureLSTM, Probabilities
    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)
    torch.set_num_threads(2)
    torch.use_deterministic_algorithms(True)
    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    run = ROOT/"ml/runs"/run_id
    run.mkdir(parents=True)
    write(run/"split.json", {k: [records[i] for i in v] for k, v in parts.items()})
    write(run/"classes.json", CLASSES)
    config = {k:v for k,v in vars(args).items() if k != "files"}
    write(run/"training.json", config)
    X, Y = torch.from_numpy(x), torch.from_numpy(y)
    train = X[parts["train"]]
    mean = train.mean((0, 1))
    scale = train.std((0, 1), unbiased=False).clamp_min(.01)
    preprocessing = dict(schema=SCHEMA, mean=mean.tolist(), scale=scale.tolist(), embedded=True)
    write(run/"preprocessing.json", preprocessing)
    model = GestureLSTM(mean, scale)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr)
    loss_fn = torch.nn.CrossEntropyLoss()

    def epoch(indices, training):
        model.train(training)
        ids = torch.tensor(indices)
        if training:
            ids = ids[torch.randperm(len(ids))]
        total, correct = 0., 0
        with torch.set_grad_enabled(training):
            for batch in ids.split(args.batch_size):
                logits = model(X[batch])
                loss = loss_fn(logits, Y[batch])
                if training:
                    optimizer.zero_grad()
                    loss.backward()
                    torch.nn.utils.clip_grad_norm_(model.parameters(), 1.)
                    optimizer.step()
                total += loss.item() * len(batch)
                correct += (logits.argmax(1) == Y[batch]).sum().item()
        return total/len(ids), correct/len(ids)

    best, best_epoch, history = float("inf"), 0, []
    for step in range(1, args.epochs+1):
        tl, ta = epoch(parts["train"], True)
        vl, va = epoch(parts["validation"], False)
        history.append(dict(trainLoss=tl, trainAccuracy=ta, validationLoss=vl, validationAccuracy=va))
        print(f"{step:03d} train loss {tl:.4f} acc {ta:.3f} | val loss {vl:.4f} acc {va:.3f}")
        if vl < best:
            best, best_epoch = vl, step
            torch.save(dict(state=model.state_dict(), epoch=step, classes=CLASSES,
                            preprocessing=preprocessing, config=config), run/"best.pt")
        if step-best_epoch >= args.patience:
            break
    write(run/"history.json", history)
    plot(history, run/"curves.png")
    model.load_state_dict(torch.load(run/"best.pt", weights_only=True)["state"])
    deployed = Probabilities(model).eval()
    test = X[parts["test"]]
    with torch.no_grad():
        expected = deployed(test).numpy()
    results = metrics(y[parts["test"]], expected.argmax(1))
    small = min(report["counts"].values()) < 50 or min(m["support"] for m in results["perClass"].values()) < 5
    summary = dict(run=run_id, schema=SCHEMA, parameters=sum(p.numel() for p in model.parameters()),
                   data=report, sizes={k:len(v) for k,v in parts.items()},
                   pilot=small, bestEpoch=best_epoch, history=history, test=results)
    write(run/"evaluation.json", summary)
    print("Small pilot only. Accuracy is not reliable." if small else "Held-out session results")
    print(json.dumps(results, indent=2), run)
    import onnx
    import onnxruntime as ort
    path = run/"gesture.onnx"
    torch.onnx.export(deployed, test[:1], str(path), input_names=["frames"],
                      output_names=["probabilities"], opset_version=17, dynamo=False)
    onnx.checker.check_model(str(path))
    engine = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    actual = np.concatenate([engine.run(None, {"frames": row[None]})[0] for row in test.numpy()])
    np.testing.assert_allclose(actual, expected, rtol=1e-4, atol=1e-5)
    np.testing.assert_array_equal(actual.argmax(1), expected.argmax(1))
    summary["onnxMaxError"] = float(np.abs(actual-expected).max())
    write(run/"evaluation.json", summary)
    # Version the model and replace the manifest last so a failed run can't mix assets.
    public = ROOT/"public/gesture-model"
    public.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(path, public/f"{run_id}.onnx")
    write(public/"manifest.tmp", summary)
    (public/"manifest.tmp").replace(public/"manifest.json")
    print("Verified ONNX max absolute error", summary["onnxMaxError"], "published to", public)


if __name__ == "__main__":
    main()
