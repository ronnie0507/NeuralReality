# Neural Reality gesture training

Neural Strike ships with a [starter LSTM](../public/strike-model/NOTICE.md).
It supports pinch and open palm for gameplay immediately. No personal clips
are needed to play. A verified seven-class personal model takes priority when
available. The steps below are for recording and training that personal model.

## Record

From the project root, run `npm ci` then `npm run dev`. Use the same browser
profile and localhost port for each visit. Open Gesture Lab and enable the camera.
Choose a label and start recording, or use Guided set for one clip of each class.
Hold the indicated pose through the capture. For swipes, start on the opposite
side and make one continuous horizontal motion after the countdown, following
the mirrored preview. For neutral, keep one relaxed hand visible. Review counts,
delete mistakes, and export before clearing site data.

Record each class in multiple independent sessions. Use **New session** when
changing setup, lighting, pose, distance, day or participant. Do not split one
continuous take into separate sessions. Cover all seven classes each time.
Aim for 50–100 distinct clips per class, ideally across seven or more sessions.
Three complete sessions permit a pipeline check but cannot establish accuracy.
A held-out session from the same person does not measure generalization to new users.

The browser uses IndexedDB so hundreds of clips fit. Export is a JSON snapshot of
all current recordings. Put the latest snapshot in `ml/data`. Use one snapshot per
profile. Remove older snapshots if a deleted recording should stay excluded.
Only the specified JSON files are read when passing explicit filenames.

## Feature contract

`src/gesture/schema.json` defines the version, ordered labels, shape and gap limit.
The JSON root contains that schema, exportedAt (UTC) and samples. Each sample
has a UUID id, session UUID, recordedAt UTC completion time, label, hand,
timestamps (30 ascending video presentation times in ms), and features (30 rows
of 67 floats). No images, video, audio or world landmarks enter this format.

Both recording and recognition call `Window30` in `src/gesture/features.ts`.
Start with normalized MediaPipe **image** coordinates and use the original
landmark order 0–20. Set s to the Euclidean XYZ distance from wrist 0 to
middle MCP 9. For every landmark i append (x0−xi, yi−y0, zi−z0) / s.
Append (1−x0, y0) and its two frame differences, with zero differences in
the first frame of every window. X increases toward the user's right in a
selfie view, independent of preview display settings. Missing, multiple,
non-finite or switched hands, a palm reference below 0.01, or gaps over
450 ms invalidate continuity. Never pad, interpolate or duplicate clips.

Python validates the stored matrices, palm norm and displacement. It does not
repeat the image transform. Only the training split sets the per-feature mean
and population standard deviation (minimum 0.01). These are PyTorch buffers,
embedded in ONNX. Do not standardize again in JavaScript. Bump the schema
version and recollect if the transform changes.

## Train and publish on Windows

Run from the repository root in PowerShell with Python 3.12 and uv.

```powershell
uv venv --python 3.12 .venv
uv pip install --python .venv/Scripts/python.exe -r ml/requirements.txt
.venv/Scripts/python.exe ml/dataset.py
.venv/Scripts/python.exe ml/train.py --epochs 60 --batch-size 32 --lr 0.001 --patience 10 --seed 42
npm run dev
```

To train on one export directly, append the quoted JSON path to the training
command. Training excludes repeated IDs and clips whose largest feature
difference from another is below 0.005. Whole session groups are assigned
to train/validation/test targeting 70/15/15 percent, requiring all classes in
each partition. Actual proportions vary with session sizes. Inspect split.json
for independent sessions. Counts below 50 per class or fewer than 5 test clips
per class flag a small pilot. Larger counts alone do not guarantee reliability.

The two-layer 64-unit LSTM uses batch-first inputs, 0.2 recurrent interlayer
dropout, and a 32-unit ReLU head with 0.3 dropout. Training uses cross-entropy
on logits, AdamW, gradient clipping and seeded CPU execution. Choose the best
checkpoint by validation loss. Evaluate the held-out test split only after
selection. Avoid tuning against the test report.

`ml/runs/<UTC run ID>/` contains split.json, training.json, classes.json,
preprocessing.json, best.pt, history.json, curves.png, evaluation.json and
gesture.onnx. Confusion matrix rows are actual labels, columns predicted,
in schema order. A class with no predictions has precision zero. The report
lists ties for the largest off-diagonal count.

The export accepts float32 frames [1,30,67] and emits probabilities [1,7].
The trainer checks ONNX validity, probability agreement (rtol 1e-4 and atol
1e-5) and matching winning classes on all test samples. Only after these checks
does it update public/gesture-model/manifest.json and the versioned ONNX file.
If training fails, any previous verified model stays in place. Reload the app
after success and rebuild with `npm run build` for a production preview.
Only publish the active model if distributing a build.

## Use

Enable Camera in Gesture Lab to view predictions and held-out metrics. In 3D
Playground choose Gestures to opt in to actions. Manual is the default. Use
one hand. Point or pinch near a projected object to select it. Fist fixes the
selected body. Open palm releases and deselects it. Swipe applies one
camera-relative horizontal impulse. Neutral does nothing. Switch to Manual or
stop tracking to release a hold. Three consecutive predictions at confidence
0.75 or higher are required. The action latch blocks repeated triggers until
a different stable prediction, with an 850 ms cooldown for new actions except
release and neutral. Latency is browser inference time, excluding webcam
capture, landmark detection and the initial 30-frame wait.
