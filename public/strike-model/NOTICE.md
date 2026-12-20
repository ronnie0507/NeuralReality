# Neural Strike starter LSTM

The bundled ONNX model supports open palm, pinch, point, fist and neutral.
For pinch, touch thumb to index finger in an OK sign. Swipe outputs are
disabled. The seven-class personal model in `public/gesture-model` takes
priority when it loads successfully.

## Sources and changes

- [HaGRID](https://github.com/hukenovs/hagrid), Alexander Kapitanov and
  collaborators, via [MediaPipe landmark conversion by AbdelazizAhmed1811](https://github.com/AbdelazizAhmed1811/Hand-Gesture-Classification-Using-MediaPipe-Landmarks-from-the-HaGRID-Dataset).
  The CSV supplies individual hand poses. We removed duplicate coordinates,
  selected eight labels, mapped OK to pinch, palm and stop to open palm,
  and grouped rock, peace and thumbs-up as neutral.
- [Egocentric XR Hand Gestures](https://huggingface.co/datasets/travis-moore/egocentric-xr-hand-gestures)
  by [Angelo Asante](https://github.com/angeloasante/egocentric-xr-hand-gestures),
  published by travis-moore under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  We grouped adjacent MediaPipe detections into short tracks by image side
  and prompt, filtering pinch prompts by thumb and index proximity. These
  are approximate labels from one recording session.

HaGRID material and the adapted starter weights are distributed under the
[Public license with attribution and conditions reserved](https://github.com/hukenovs/hagrid/blob/master/license/en_us.pdf).
Keep attribution, license links and change notices with redistributed weights.
The material is provided without warranties. No endorsement is implied.

## Training and limitations

Install `ml/requirements.txt` and run `python ml/train_strike.py` from the
project root. Downloads are checked against SHA-256 values in the trainer.
Inputs and checkpoints stay in `ml/data/strike` and `ml/runs`. The script
publishes the versioned ONNX file and manifest here after verifying output
agreement with PyTorch. Run `npm run build` to update a production preview.

The model learns from 9,387 individual poses and 357 non-overlapping
three-frame sequences. It uses normalized planar landmark distances.
The ONNX input is [1, 3, 67]. The manifest's window overrides the 30-frame
recording schema for this model only. The seven output slots preserve label
order and the two swipe probabilities are masked.

The checkpoint was selected on 1,877 still images. The image split lacks
participant IDs and the motion windows are training examples. Neither
provides an independent estimate of webcam accuracy or gameplay latency.
Present one hand facing the camera in good light. Other poses, partial
occlusion and edge-on views can cause false triggers or missed gestures.
