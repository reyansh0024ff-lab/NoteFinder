# NoteGuard AI

NoteGuard AI is a browser-based prototype that screens a photo of a currency note and returns a likely result: real, needs manual check, or possibly fake.

Important: this is not bank-grade counterfeit detection. A single photo cannot reliably verify watermark, paper feel, raised print, magnetic ink, UV response, security thread behavior, or other physical features. Use this as an educational screening aid only.

## What It Does

- Uploads or captures a note photo in the browser.
- Detects the likely note area in the image.
- Scores note-like signals such as aspect ratio, resolution, sharpness, printed detail, contrast, color variation, and lighting.
- Shows the result, confidence, metric bars, and reasons.
- Runs locally with no server and no external API key.

## Run It

Open `index.html` in a browser.

For a local server:

```powershell
python -m http.server 4173
```

Then open `http://localhost:4173`.

## How To Make It A Real Trained AI

The current app contains a local image-analysis scorer in `app.js`. To turn it into a stronger classifier:

1. Collect a labeled dataset of genuine and counterfeit notes for the target currency.
2. Train a model with consistent photo conditions and separate test data.
3. Export the model for browser inference, such as TensorFlow.js.
4. Replace `scoreAuthenticity()` in `app.js` with the trained model output.
5. Keep the metric and findings UI as explainability around the model result.

Real deployments should be tested against notes from different years, denominations, lighting conditions, cameras, and damage levels.
