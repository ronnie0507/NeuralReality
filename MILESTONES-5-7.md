# Neural Reality · Milestones 5–7

Install dependencies with `npm ci` after updating the checkout.

## Run after restarting Windows

In PowerShell, from the project directory, use the installed dependencies.

```powershell
npm run dev
```

Open the localhost URL that Vite prints. Use the same browser profile and origin, including the port, to revisit saved analytics. On a fresh checkout run `npm ci` first. To test and serve the production build, use the following commands. The tests use Node's native TypeScript support and ran on Node 26.13.0.

```powershell
node --test tests/*.test.mjs
npm run build
npm run preview -- --host 127.0.0.1 --port 4184
```

## 5 · Voice control

Open **Voice control** and select **Start listening**. Allow microphone access if prompted. Wait for **Listening**, say one command and pause briefly. In the playground try “Create a cube”. To stop capture, select **Stop listening**, disable voice in Settings or switch tabs. Closing the panel leaves listening active for hands-free use.

**On device** is the default on supported browsers. Serve the app on localhost or HTTPS. The first start loads the [bundled Vosk English model](public/voice-model/NOTICE.md) (about 41 MB) and recognition runtime. Audio runs through a mono AudioWorklet and a local WebAssembly worker. The app does not save or upload the audio. If you select **Browser service**, the browser may process speech remotely. A service failure switches to local recognition when supported. Denied microphone access still requires changing the site permission.

Only complete final utterances pass through normalization, the intent allowlist and the application dispatcher. Duplicate results are suppressed. The panel shows microphone status, processing, transcripts, results, errors and the last six entries in memory. Stop, disable, hide-tab and unmount paths abort recognition. No microphone levels are inferred from speech text.

| Context | Commands |
| --- | --- |
| Objects | Spawn cube, spawn sphere, create a ring, delete selected object, clear all objects, reset scene |
| Physics | Pause simulation, resume simulation, increase gravity, decrease gravity, launch selected object |
| Workspace | Enter playground, open gesture lab, open game arena, toggle camera, show analytics |
| Game | Start game, pause game, resume game, restart game, exit game |

“Create a cube”, “add a sphere”, “remove object”, “stop simulation” and “continue simulation” are also accepted. Deletion, clearing, resetting, restarting, exiting and navigating away from a game or the lab require on-screen confirmation. A prompt expires after 15 seconds and checks for changes in page, selection and scene objects. Mouse, voice and gesture controls share the existing simulation and tracking state. The status bar identifies the latest input source.

**Verification** · Edge opened the actual default Realtek microphone at 48 kHz in an isolated hardware check. The track changed from live to ended when released. In separate tests Brave and Edge processed synthesized English audio through the on-device recognizer. A simulated Web Speech network failure switched to local processing. “Create a cube” added an object, “Clear all objects” requested confirmation, and stopping during a pending microphone request released the stream. Live human speech remains unverified. Simulated Web Speech events exercised all three spawn types, selection and launch, pause and resume, gravity, confirmation and cancellation, unrelated speech rejection, navigation, unsupported browsers, denied permission and disabling during listening. A controlled camera stream exercised the actual MediaPipe worker while simulated speech was active. It detected one hand and the toggle command stopped the stream.

## 6 · NEURAL STRIKE

Select **Game Arena**, pick Easy, Normal or Hard and press **Start game**. Click to fire where you aim. Lead the moving targets slightly. P pauses or resumes, R restarts and Escape pauses during play or exits from pause. The speaker button switches synthesized effects on and off.

A three-second countdown precedes 60 seconds of play. Difficulty controls target speed, radius, spawn interval, lifetime and simultaneous target limit. The arena reuses the shared Three.js environment, React Three Rapier, manual physics clock and metrics hooks. A separate physics world keeps playground objects out of the round. Dynamic projectiles use continuous collision detection against moving kinematic ball colliders. Only collision events with both IDs still active score. The arena reuses twelve target bodies and two projectile bodies. Before each physics step it parks inactive bodies outside the play area and activates new ones in place. Scoring waits for Rapier to finish dispatching contacts. Bursts, score labels, combo indicators and tones provide feedback.

Normal, fast and short-lived bonus targets award 100, 200 and 300 base points. Consecutive hits multiply points up to 5×. A missed shot resets the streak. The results distinguish expired targets from missed shots. Accuracy is hits divided by shots, with zero for an empty round. Restart and exit discard incomplete results.

Select **Enable hand controls**, allow the camera and show one hand. Move your palm to aim. Touch thumb and index finger together with the other three fingers up. When the crosshair turns gold, open your hand to fire. Aim follows the knuckles to avoid fingertip movement during release. Two confident predictions arm the shot. A tuned profile can release on the first open-palm prediction above 98% confidence when the fingertips are clearly separated. A 230 ms cooldown limits repeat shots. The [starter LSTM](public/strike-model/NOTICE.md) supports this loop. A trained personal model adds swipes for offset launches. The mouse remains available.

**Personal calibration** · Open **Calibrate aim & shooting** with the starter model and follow the eleven prompts. The browser uses six holds to fit a regularized correction for the open-palm and pinch scores from the frozen LSTM's 32-unit activation, fingertip gap and bias. It estimates an aim dead zone from the spread of the knuckle positions. The last five holds check the expected poses and two releases before replacing a profile. These are same-session checks. The replay compares raw and filtered movement during those holds.

The browser stores only 34 adjustment weights, a radius and the starter run ID under `nr.strike.tuning.v1`. Calibration does not save video or hand samples. Stay on the same browser profile, hostname and port. Select **Retune** to repeat or **Reset tuning** to remove the adjustments. The playground, Gesture Studio and seven-class personal exports use their original controls.

**Verification** · Automated pointer clicks at visible target centers exercised real Rapier collisions in Edge. A complete Easy round produced 3,000 points, 5 hits from 6 shots, 1 missed shot, 26 expired targets, 83.3% accuracy and a best combo of 5. Another run reached 11 consecutive hits and a deliberate miss reset the streak. Pause froze the timer and statistics. Countdown, resume, restart, play again, exit, difficulty and mute controls were exercised. Simulated game voice commands covered start, pause, resume, confirmed restart, cancelled exit and confirmed exit. No abandoned round appeared in the completed history.

## 7 · AI Analytics

The central metrics store collects events at the measurement sites. The dashboard separates current-page cards, local history and model evaluation. The **FPS** button in the playground and arena opens live telemetry without leaving the simulation. Scenes suspend on the Analytics page, which preserves timestamps for the latest readings. Enabling the camera there supplies live tracking data.

- **Performance** shows current, last, average and peak FPS, detector processing time, ONNX session execution time and physics step time. Input preparation is outside the ONNX timing interval. Body counts include fixed bodies. Camera dimensions, detected hands, video FPS and browser information are shown when available.
- **Gestures** counts each completed prediction once, with class distribution, mean confidence, uncertainty below 75%, transitions within a session and a filterable confidence and latency plot of up to 90 recent predictions.
- **Model** uses the training manifest and versioned ONNX export from `ml/train.py`. It provides training and validation loss and accuracy by epoch, held-out accuracy, actual versus predicted counts, precision, recall, F1 and support. The architecture in `ml/model.py` has two 64-unit LSTM layers, a 32-unit head, 30 frames of 67 input features, seven classes and 69,639 parameters. The parameter count was checked with PyTorch.
- **Voice** aggregates intent frequency, successful and failed actions, unmatched speech and success rate. Cancelled commands count as unsuccessful. Unmatched utterances stay outside the denominator. The browser test recorded 7 successful actions and 1 cancellation from 8 recognized commands.
- **Arena** aggregates completed rounds, targets, mean and high scores, mean accuracy, best combo, duration and difficulty. Expand a round to inspect its results.
- **Sessions** shows current and previous local summaries. The store uses `nr.metrics.v1` in localStorage with up to 30 saved summaries, 180 predictions, 60 command events and 100 completed games. It saves command names and outcomes without transcripts, audio or video. Reset removes only that analytics key and in-memory analytics. Voice preferences, the model and dataset are separate.

**Verification** · The completed round matched the results page and survived refresh. Reset cleared the saved round. The mobile check at 390 px showed no horizontal page overflow. A Python unit check with isolated inputs verified confusion matrix orientation, precision and recall. The renderer also checks row support, total test count and diagonal accuracy before displaying evaluation results. No test fixtures were written to the model or analytics history.

**Pending validation** · No collected training dataset, trained checkpoint, published ONNX model or held-out evaluation was available. The app shows the unavailable state. Live LSTM predictions, gesture firing and real training curves, confusion values and class scores remain unverified. Follow `ml/README.md` for dataset collection, training and publication.

**Performance and build** · The store aggregates readings in memory, flushes dirty data every five seconds and on page hide, and saves commands and completed games immediately. The live panel refreshes every 750 ms. An Edge playground sample showed 60.1 FPS and a mean physics step of 0.469 ms. A controlled MediaPipe test had a slow first result. These are individual observations. No controlled overhead benchmark was run. Browser timer resolution can round short steps to zero. The final TypeScript and Vite production build passed with a large-chunk warning for the 3.65 MB main JavaScript bundle. All four Node regression tests and Git whitespace checks passed.

## File inventory

| Area | Created |
| --- | --- |
| Voice | `src/voice/VoicePanel.tsx`, `src/voice/commands.ts`, `src/voice/voice.css` |
| Arena | `src/arena/Arena.tsx`, `src/arena/Field.tsx`, `src/arena/match.ts`, `src/arena/arena.css` |
| Analytics | `src/analytics/Analytics.tsx`, `src/analytics/metrics.ts`, `src/analytics/analytics.css` |
| Verification and report | `tests/milestones.test.mjs`, `MILESTONES-5-7.md` |

Modified `src/App.tsx`, `src/CameraPanel.tsx`, `src/handTracking.ts`, `src/Scene.tsx`, `src/PhysicsPanel.tsx`, `src/physics.ts`, `src/gesture/Prediction.tsx`, `src/gesture/recognition.ts`, `src/gesture/runtime.ts` and `ml/train.py`.
