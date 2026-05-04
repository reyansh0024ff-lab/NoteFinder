const fileInput = document.querySelector("#fileInput");
const dropZone = document.querySelector("#dropZone");
const sampleButton = document.querySelector("#sampleButton");
const resetButton = document.querySelector("#resetButton");
const currencySelect = document.querySelector("#currency");
const canvas = document.querySelector("#previewCanvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const emptyState = document.querySelector("#emptyState");
const imageName = document.querySelector("#imageName");
const imageSize = document.querySelector("#imageSize");
const verdictBlock = document.querySelector("#verdictBlock");
const verdictText = document.querySelector("#verdictText");
const verdictDetail = document.querySelector("#verdictDetail");
const scoreRing = document.querySelector("#scoreRing");
const scoreValue = document.querySelector("#scoreValue");
const confidenceText = document.querySelector("#confidenceText");
const metricList = document.querySelector("#metricList");
const findingsList = document.querySelector("#findingsList");

const RING_LENGTH = 308;
const MAX_ANALYSIS_WIDTH = 520;

const currencyProfiles = {
  auto: { label: "mixed notes", minRatio: 1.55, maxRatio: 2.8 },
  inr: { label: "INR notes", minRatio: 1.75, maxRatio: 2.65 },
  usd: { label: "USD notes", minRatio: 2.2, maxRatio: 2.52 },
  eur: { label: "EUR notes", minRatio: 1.7, maxRatio: 2.28 },
};

const metricLabels = [
  ["shape", "Note shape"],
  ["resolution", "Resolution"],
  ["focus", "Focus"],
  ["contrast", "Contrast"],
  ["texture", "Fine detail"],
  ["color", "Color variation"],
  ["lighting", "Lighting"],
];

let currentBitmap = null;
let currentImageMeta = null;

dropZone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) analyzeFile(file);
});

["dragenter", "dragover"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("drag-over");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("drag-over");
  });
});

dropZone.addEventListener("drop", (event) => {
  const [file] = event.dataTransfer.files;
  if (file) analyzeFile(file);
});

sampleButton.addEventListener("click", () => {
  const sample = makeDemoNote();
  analyzeBitmap(sample.bitmap, {
    name: sample.name,
    sizeText: `${sample.bitmap.width} x ${sample.bitmap.height}`,
  });
});

resetButton.addEventListener("click", resetApp);
currencySelect.addEventListener("change", () => {
  if (currentBitmap && currentImageMeta) {
    analyzeBitmap(currentBitmap, currentImageMeta);
  }
});

window.addEventListener("resize", () => {
  if (currentBitmap && currentImageMeta) {
    drawPreview(currentBitmap);
  }
});

resetApp();

async function analyzeFile(file) {
  if (!file.type.startsWith("image/")) {
    setFindingOnly("Please choose an image file.");
    return;
  }

  const bitmap = await createImageBitmap(file);
  currentBitmap = bitmap;
  currentImageMeta = {
    name: file.name,
    sizeText: `${bitmap.width} x ${bitmap.height}`,
  };

  analyzeBitmap(bitmap, currentImageMeta);
}

function analyzeBitmap(bitmap, meta) {
  currentBitmap = bitmap;
  currentImageMeta = meta;
  imageName.textContent = meta.name;
  imageSize.textContent = meta.sizeText;
  resetButton.disabled = false;
  emptyState.classList.add("is-hidden");

  const preview = drawPreview(bitmap);
  const data = buildAnalysisData(bitmap);
  const result = scoreAuthenticity(data, currencySelect.value);

  drawBounds(preview, result.bounds);
  renderResult(result);
}

function drawPreview(bitmap) {
  const wrap = canvas.parentElement;
  const displayWidth = Math.max(320, wrap.clientWidth);
  const displayHeight = Math.max(360, wrap.clientHeight);
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(displayWidth * ratio);
  canvas.height = Math.round(displayHeight * ratio);
  canvas.style.width = `${displayWidth}px`;
  canvas.style.height = `${displayHeight}px`;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, displayWidth, displayHeight);
  ctx.fillStyle = "#edf1f3";
  ctx.fillRect(0, 0, displayWidth, displayHeight);

  const fit = contain(bitmap.width, bitmap.height, displayWidth - 32, displayHeight - 32);
  ctx.drawImage(bitmap, fit.x, fit.y, fit.width, fit.height);
  return fit;
}

function drawBounds(preview, bounds) {
  if (!bounds || bounds.source === "full") return;

  const scaleX = preview.width / bounds.analysisWidth;
  const scaleY = preview.height / bounds.analysisHeight;
  const x = preview.x + bounds.x * scaleX;
  const y = preview.y + bounds.y * scaleY;
  const width = bounds.width * scaleX;
  const height = bounds.height * scaleY;

  ctx.save();
  ctx.strokeStyle = "rgba(20, 124, 105, 0.95)";
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 7]);
  ctx.strokeRect(x, y, width, height);
  ctx.restore();
}

function contain(sourceWidth, sourceHeight, maxWidth, maxHeight) {
  const scale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return {
    x: (maxWidth + 32 - width) / 2,
    y: (maxHeight + 32 - height) / 2,
    width,
    height,
  };
}

function buildAnalysisData(bitmap) {
  const scale = Math.min(1, MAX_ANALYSIS_WIDTH / bitmap.width);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const analysisCanvas = document.createElement("canvas");
  const analysisCtx = analysisCanvas.getContext("2d", { willReadFrequently: true });
  analysisCanvas.width = width;
  analysisCanvas.height = height;
  analysisCtx.drawImage(bitmap, 0, 0, width, height);
  const imageData = analysisCtx.getImageData(0, 0, width, height);
  return {
    imageData,
    width,
    height,
    originalWidth: bitmap.width,
    originalHeight: bitmap.height,
    scale,
  };
}

function scoreAuthenticity(data, currencyKey) {
  const { imageData, width, height, originalWidth, originalHeight, scale } = data;
  const bounds = detectNoteBounds(imageData, width, height);
  const profile = currencyProfiles[currencyKey] || currencyProfiles.auto;
  const crop = cropData(imageData, bounds);
  const pixels = crop.pixels;
  const gray = new Float32Array(crop.width * crop.height);
  const saturationValues = [];
  const luminanceValues = [];

  for (let index = 0, pixelIndex = 0; index < pixels.length; index += 4, pixelIndex += 1) {
    const r = pixels[index];
    const g = pixels[index + 1];
    const b = pixels[index + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    gray[pixelIndex] = luminance;
    luminanceValues.push(luminance);
    saturationValues.push(max === 0 ? 0 : (max - min) / max);
  }

  luminanceValues.sort((a, b) => a - b);
  saturationValues.sort((a, b) => a - b);

  const contrastRange = percentile(luminanceValues, 0.92) - percentile(luminanceValues, 0.08);
  const saturationSpread = percentile(saturationValues, 0.88) - percentile(saturationValues, 0.18);
  const brightnessMean = average(luminanceValues);
  const edge = edgeStats(gray, crop.width, crop.height);
  const texture = textureScore(gray, crop.width, crop.height);
  const lighting = lightingScore(gray, crop.width, crop.height);
  const noteRatio = Math.max(crop.width / crop.height, crop.height / crop.width);
  const ratioCenter = (profile.minRatio + profile.maxRatio) / 2;
  const ratioHalfRange = (profile.maxRatio - profile.minRatio) / 2;

  const shapeScore = clamp(100 - (Math.abs(noteRatio - ratioCenter) / ratioHalfRange) * 45, 0, 100);
  const originalCropWidth = crop.width / scale;
  const originalCropHeight = crop.height / scale;
  const originalShortSide = Math.min(originalCropWidth, originalCropHeight);
  const originalArea = originalCropWidth * originalCropHeight;
  const resolutionScore = clamp((originalShortSide - 180) / 4.2, 0, 100);
  const focusScore = clamp((edge.lapVariance - 24) / 2.7, 0, 100);
  const contrastScore = clamp((contrastRange - 42) * 1.6, 0, 100);
  const colorScore = clamp((saturationSpread - 0.08) * 290, 0, 100);
  const textureSignal = clamp((texture - 55) * 1.2, 0, 100);
  const lightingSignal = clamp(100 - lighting * 1.25, 0, 100);
  const areaCoverage = (bounds.width * bounds.height) / (width * height);
  const coverageAdjustment = bounds.source === "detected" ? clamp(areaCoverage * 155, 35, 100) : 76;

  const metrics = {
    shape: Math.round(shapeScore),
    resolution: Math.round(resolutionScore),
    focus: Math.round(focusScore),
    contrast: Math.round(contrastScore),
    texture: Math.round(textureSignal),
    color: Math.round(colorScore),
    lighting: Math.round(lightingSignal),
  };

  let score =
    metrics.shape * 0.12 +
    metrics.resolution * 0.17 +
    metrics.focus * 0.18 +
    metrics.contrast * 0.12 +
    metrics.texture * 0.17 +
    metrics.color * 0.1 +
    metrics.lighting * 0.14;

  score = score * 0.9 + coverageAdjustment * 0.1;

  if (brightnessMean < 52 || brightnessMean > 226) {
    score -= 10;
  }

  if (edge.edgeDensity < 0.035) {
    score -= 12;
  } else if (edge.edgeDensity > 0.34) {
    score -= 8;
  }

  score = Math.round(clamp(score, 0, 100));

  const lowPhotoQuality = metrics.resolution < 42 || metrics.focus < 38 || metrics.lighting < 35;
  const verdict = makeVerdict(score, lowPhotoQuality);
  const findings = buildFindings({
    score,
    lowPhotoQuality,
    metrics,
    noteRatio,
    profile,
    edgeDensity: edge.edgeDensity,
    contrastRange,
    saturationSpread,
    bounds,
  });

  return {
    bounds: { ...bounds, analysisWidth: width, analysisHeight: height },
    score,
    verdict,
    metrics,
    findings,
    diagnostics: {
      originalArea,
      noteRatio,
      brightnessMean,
      contrastRange,
      saturationSpread,
      edgeDensity: edge.edgeDensity,
    },
  };
}

function detectNoteBounds(imageData, width, height) {
  const { data } = imageData;
  const corner = sampleCornerColor(data, width, height);
  const step = Math.max(2, Math.round(Math.min(width, height) / 180));
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let hits = 0;
  let samples = 0;

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const index = (y * width + x) * 4;
      const distance = colorDistance(data[index], data[index + 1], data[index + 2], corner);
      const lum = 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
      const lumDistance = Math.abs(lum - corner.luminance);
      samples += 1;
      if (distance > 34 || lumDistance > 42) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
        hits += 1;
      }
    }
  }

  const hitRatio = hits / Math.max(samples, 1);
  const boxWidth = maxX - minX;
  const boxHeight = maxY - minY;
  const plausible =
    hitRatio > 0.045 &&
    hitRatio < 0.86 &&
    boxWidth > width * 0.28 &&
    boxHeight > height * 0.2;

  if (!plausible) {
    return {
      x: 0,
      y: 0,
      width,
      height,
      source: "full",
    };
  }

  const padX = Math.round(boxWidth * 0.035);
  const padY = Math.round(boxHeight * 0.035);
  return {
    x: clamp(minX - padX, 0, width - 1),
    y: clamp(minY - padY, 0, height - 1),
    width: clamp(boxWidth + padX * 2, 1, width),
    height: clamp(boxHeight + padY * 2, 1, height),
    source: "detected",
  };
}

function sampleCornerColor(data, width, height) {
  const patch = Math.max(8, Math.round(Math.min(width, height) * 0.08));
  const corners = [
    [0, 0],
    [width - patch, 0],
    [0, height - patch],
    [width - patch, height - patch],
  ];
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;

  corners.forEach(([startX, startY]) => {
    for (let y = startY; y < startY + patch; y += 2) {
      for (let x = startX; x < startX + patch; x += 2) {
        const index = (y * width + x) * 4;
        r += data[index];
        g += data[index + 1];
        b += data[index + 2];
        count += 1;
      }
    }
  });

  r /= count;
  g /= count;
  b /= count;
  return {
    r,
    g,
    b,
    luminance: 0.2126 * r + 0.7152 * g + 0.0722 * b,
  };
}

function cropData(imageData, bounds) {
  const source = imageData.data;
  const cropWidth = Math.max(1, Math.round(bounds.width));
  const cropHeight = Math.max(1, Math.round(bounds.height));
  const pixels = new Uint8ClampedArray(cropWidth * cropHeight * 4);

  for (let y = 0; y < cropHeight; y += 1) {
    for (let x = 0; x < cropWidth; x += 1) {
      const sourceX = Math.min(imageData.width - 1, Math.round(bounds.x + x));
      const sourceY = Math.min(imageData.height - 1, Math.round(bounds.y + y));
      const sourceIndex = (sourceY * imageData.width + sourceX) * 4;
      const targetIndex = (y * cropWidth + x) * 4;
      pixels[targetIndex] = source[sourceIndex];
      pixels[targetIndex + 1] = source[sourceIndex + 1];
      pixels[targetIndex + 2] = source[sourceIndex + 2];
      pixels[targetIndex + 3] = 255;
    }
  }

  return {
    pixels,
    width: cropWidth,
    height: cropHeight,
  };
}

function edgeStats(gray, width, height) {
  if (width < 3 || height < 3) {
    return { lapVariance: 0, edgeDensity: 0 };
  }

  let lapSum = 0;
  let lapSquareSum = 0;
  let edgeHits = 0;
  let count = 0;

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const center = gray[y * width + x];
      const left = gray[y * width + x - 1];
      const right = gray[y * width + x + 1];
      const top = gray[(y - 1) * width + x];
      const bottom = gray[(y + 1) * width + x];
      const lap = Math.abs(4 * center - left - right - top - bottom);
      const gradX = right - left;
      const gradY = bottom - top;
      const grad = Math.sqrt(gradX * gradX + gradY * gradY);
      lapSum += lap;
      lapSquareSum += lap * lap;
      edgeHits += grad > 34 ? 1 : 0;
      count += 1;
    }
  }

  const mean = lapSum / count;
  return {
    lapVariance: lapSquareSum / count - mean * mean,
    edgeDensity: edgeHits / count,
  };
}

function textureScore(gray, width, height) {
  const block = Math.max(8, Math.round(Math.min(width, height) / 22));
  const scores = [];

  for (let y = 0; y < height - block; y += block) {
    for (let x = 0; x < width - block; x += block) {
      let sum = 0;
      let sumSquares = 0;
      let count = 0;
      for (let yy = 0; yy < block; yy += 2) {
        for (let xx = 0; xx < block; xx += 2) {
          const value = gray[(y + yy) * width + x + xx];
          sum += value;
          sumSquares += value * value;
          count += 1;
        }
      }
      const mean = sum / count;
      scores.push(Math.sqrt(Math.max(0, sumSquares / count - mean * mean)));
    }
  }

  scores.sort((a, b) => a - b);
  return percentile(scores, 0.72) * 4.4;
}

function lightingScore(gray, width, height) {
  const quadrants = [
    [0, 0, Math.floor(width / 2), Math.floor(height / 2)],
    [Math.floor(width / 2), 0, width, Math.floor(height / 2)],
    [0, Math.floor(height / 2), Math.floor(width / 2), height],
    [Math.floor(width / 2), Math.floor(height / 2), width, height],
  ];
  const means = quadrants.map(([x1, y1, x2, y2]) => {
    let sum = 0;
    let count = 0;
    const step = Math.max(1, Math.round(Math.min(width, height) / 140));
    for (let y = y1; y < y2; y += step) {
      for (let x = x1; x < x2; x += step) {
        sum += gray[y * width + x];
        count += 1;
      }
    }
    return sum / Math.max(count, 1);
  });

  return Math.max(...means) - Math.min(...means);
}

function makeVerdict(score, lowPhotoQuality) {
  if (lowPhotoQuality && score < 62) {
    return {
      label: "Retake photo",
      tone: "review",
      detail: "The image is not clear enough for a reliable screening result.",
      confidence: "Low confidence",
    };
  }

  if (score >= 72) {
    return {
      label: "Likely real",
      tone: "real",
      detail: "The photo contains several banknote-like quality and detail signals.",
      confidence: "Medium confidence",
    };
  }

  if (score >= 54) {
    return {
      label: "Needs manual check",
      tone: "review",
      detail: "The note has mixed signals. Inspect watermark, security thread, microtext, and UV features.",
      confidence: "Low to medium confidence",
    };
  }

  return {
    label: "Possibly fake",
    tone: "fake",
    detail: "The photo is missing several expected note-like image signals.",
    confidence: "Low confidence",
  };
}

function buildFindings(details) {
  const findings = [];
  const profile = details.profile;

  if (details.bounds.source === "detected") {
    findings.push("The app found a note-shaped area and analyzed that region.");
  } else {
    findings.push("The full photo was analyzed because a clean note boundary was not detected.");
  }

  if (details.noteRatio >= profile.minRatio && details.noteRatio <= profile.maxRatio) {
    findings.push(`The visible shape is plausible for ${profile.label}.`);
  } else {
    findings.push("The visible shape does not closely match the selected currency profile.");
  }

  if (details.metrics.focus >= 60) {
    findings.push("Edges and printed details look sharp enough for screening.");
  } else {
    findings.push("Fine detail looks soft or blurred; retake with more light and less motion.");
  }

  if (details.metrics.texture >= 58) {
    findings.push("The note area contains varied micro-texture and printed detail.");
  } else {
    findings.push("The note area has limited fine texture, which can happen with photocopies or poor photos.");
  }

  if (details.metrics.lighting < 45) {
    findings.push("Uneven lighting or glare may be hiding security cues.");
  }

  if (details.score >= 72) {
    findings.push("Still verify physical features before accepting the note.");
  } else if (!details.lowPhotoQuality) {
    findings.push("A second photo under different lighting can help confirm the result.");
  }

  return findings.slice(0, 6);
}

function renderResult(result) {
  verdictBlock.className = `verdict-block is-${result.verdict.tone}`;
  verdictText.textContent = result.verdict.label;
  verdictDetail.textContent = result.verdict.detail;
  scoreValue.textContent = `${result.score}`;
  confidenceText.textContent = result.verdict.confidence;
  const ringOffset = RING_LENGTH - (RING_LENGTH * result.score) / 100;
  scoreRing.style.strokeDashoffset = ringOffset;
  scoreRing.style.stroke = scoreColor(result.score);

  metricList.replaceChildren(
    ...metricLabels.map(([key, label]) => {
      const metric = document.createElement("div");
      metric.className = "metric";

      const head = document.createElement("div");
      head.className = "metric-head";

      const name = document.createElement("span");
      name.textContent = label;

      const value = document.createElement("span");
      value.textContent = `${result.metrics[key]}%`;

      const bar = document.createElement("div");
      bar.className = "metric-bar";

      const fill = document.createElement("span");
      fill.style.width = `${result.metrics[key]}%`;
      fill.style.background = scoreColor(result.metrics[key]);

      head.append(name, value);
      bar.append(fill);
      metric.append(head, bar);
      return metric;
    })
  );

  findingsList.replaceChildren(
    ...result.findings.map((finding) => {
      const item = document.createElement("li");
      item.textContent = finding;
      return item;
    })
  );
}

function setFindingOnly(message) {
  findingsList.replaceChildren(document.createElement("li"));
  findingsList.firstElementChild.textContent = message;
}

function resetApp() {
  currentBitmap = null;
  currentImageMeta = null;
  fileInput.value = "";
  imageName.textContent = "No image selected";
  imageSize.textContent = "Waiting";
  resetButton.disabled = true;
  emptyState.classList.remove("is-hidden");
  verdictBlock.className = "verdict-block";
  verdictText.textContent = "Ready to scan";
  verdictDetail.textContent = "The result will appear after a photo is analyzed.";
  scoreValue.textContent = "--";
  confidenceText.textContent = "No scan yet";
  scoreRing.style.strokeDashoffset = RING_LENGTH;
  scoreRing.style.stroke = "var(--blue)";
  metricList.replaceChildren();
  findingsList.replaceChildren(document.createElement("li"));
  findingsList.firstElementChild.textContent = "Waiting for an image.";
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

function makeDemoNote() {
  const demoCanvas = document.createElement("canvas");
  demoCanvas.width = 1200;
  demoCanvas.height = 530;
  const demoCtx = demoCanvas.getContext("2d");
  const gradient = demoCtx.createLinearGradient(0, 0, demoCanvas.width, demoCanvas.height);
  gradient.addColorStop(0, "#d7ebe2");
  gradient.addColorStop(0.48, "#f4efd8");
  gradient.addColorStop(1, "#d9e3f3");

  demoCtx.fillStyle = "#ebe7da";
  demoCtx.fillRect(0, 0, demoCanvas.width, demoCanvas.height);
  demoCtx.save();
  demoCtx.translate(55, 52);
  demoCtx.rotate(-0.018);
  demoCtx.fillStyle = gradient;
  demoCtx.fillRect(0, 0, 1080, 410);
  demoCtx.strokeStyle = "#3f4f5e";
  demoCtx.lineWidth = 6;
  demoCtx.strokeRect(0, 0, 1080, 410);
  demoCtx.strokeStyle = "rgba(63, 79, 94, 0.5)";
  demoCtx.lineWidth = 2;
  demoCtx.strokeRect(28, 28, 1024, 354);

  demoCtx.fillStyle = "rgba(20, 124, 105, 0.17)";
  for (let x = 70; x < 990; x += 48) {
    demoCtx.beginPath();
    demoCtx.arc(x, 205 + Math.sin(x * 0.02) * 58, 30, 0, Math.PI * 2);
    demoCtx.fill();
  }

  demoCtx.strokeStyle = "rgba(47, 95, 152, 0.44)";
  for (let y = 70; y < 340; y += 22) {
    demoCtx.beginPath();
    demoCtx.moveTo(80, y);
    demoCtx.bezierCurveTo(270, y + 42, 460, y - 34, 650, y + 18);
    demoCtx.bezierCurveTo(780, y + 54, 900, y - 36, 1010, y + 8);
    demoCtx.stroke();
  }

  demoCtx.fillStyle = "rgba(255, 255, 255, 0.5)";
  demoCtx.beginPath();
  demoCtx.arc(250, 205, 110, 0, Math.PI * 2);
  demoCtx.fill();
  demoCtx.strokeStyle = "rgba(31, 41, 51, 0.38)";
  demoCtx.stroke();

  demoCtx.fillStyle = "#314251";
  demoCtx.font = "700 42px Georgia";
  demoCtx.fillText("NOTEGUARD", 420, 160);
  demoCtx.font = "700 82px Georgia";
  demoCtx.fillText("500", 810, 300);
  demoCtx.font = "14px Consolas";
  for (let y = 235; y < 360; y += 16) {
    demoCtx.fillText("MICRO PRINT SECURITY LINE NG-500", 410, y);
  }

  demoCtx.restore();
  return {
    name: "demo-banknote.png",
    bitmap: demoCanvas,
  };
}

function scoreColor(score) {
  if (score >= 72) return "var(--mint)";
  if (score >= 54) return "var(--amber)";
  return "var(--red)";
}

function percentile(values, amount) {
  if (!values.length) return 0;
  const index = clamp(Math.round((values.length - 1) * amount), 0, values.length - 1);
  return values[index];
}

function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
}

function colorDistance(r, g, b, target) {
  const dr = r - target.r;
  const dg = g - target.g;
  const db = b - target.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
