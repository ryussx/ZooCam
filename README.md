# Zoo Cam

A camera app that swaps faces for 3D cartoon animal heads in real time — penguin, bunny, cat, dog, frog and panda. The head follows your face as it turns and tilts, opens its mouth when you do, and blinks when you blink.

**[Download the latest APK](../../releases/latest/download/ZooCam.apk)** (Android). Every push to `main` rebuilds it, and each build installs over the previous one.

## Using it

- Pick an animal from the row at the bottom.
- **Your own photos:** tap **+** at the end of the row and choose a picture (a pet, a friend, a drawing). Fit the face in the circle, then place the mouth marker on its mouth. The mask is kept for next time and opens its mouth when you open yours. Hold a photo mask to remove it.
- Up to four faces are tracked at once. **Tap a face** to switch its mask off or on, so one person can stay themselves while another becomes a penguin.
- **Photo / Video** switches the shutter. Videos record with sound, up to 60 seconds.
- Photos are saved to `Pictures/ZooCam` and videos to `Movies/ZooCam`. The share button sends the last capture to another app.
- The top-left button switches between the front and back cameras.

Everything runs on the phone. No image or video leaves the device.

## How it works

| Part | What does it |
| --- | --- |
| Face tracking | [MediaPipe Face Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker): 478 points per face plus expression values (jaw open, blink, smile) |
| Head pose | `src/tracker.ts` — position, size and rotation from four landmarks (cheeks, forehead, chin) |
| Animal heads | `src/heads.ts` — built from spheres, cones and capsules in Three.js, so there are no model files |
| Photo masks | `src/photo.ts`, `src/editor.ts` — the photo is wrapped on a dome; the part below the mouth line is a second copy that is pulled down to reveal a mouth interior |
| Capture | `src/capture.ts` — the camera frame and the 3D layer are drawn into one canvas, then saved |
| App shell | Capacitor 6 (Android) |

### Adding an animal

Add a function in `src/heads.ts` that builds a head around a unit sphere facing +Z and returns `finish(group, applyExpression)`, then add it to the `ANIMALS` list. The picker updates itself.

## Building locally

```bash
npm install
npm run dev        # browser preview at http://localhost:5173
npm run apk        # debug APK in android/app/build/outputs/apk/debug/
```

`npm run dev -- --open "/?img=photo.jpg"` runs the filter on a still image placed in `public/`, which is handy when no webcam is available.

## Signing

Builds are signed with the keystore committed at `android/app/ci.keystore`, so updates install in place. Anyone with this repository can sign an APK with the same key; to keep the key private, add the repository secrets `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS` and `KEY_PASSWORD` and delete the committed file.

## License

MIT. MediaPipe and its face model are Apache-2.0 (Google).
