import os, json, io, secrets, warnings
from pathlib import Path
from fastapi import FastAPI, File, UploadFile, Header, HTTPException
from PIL import Image, ImageOps
import torch
from torch import nn
from torchvision import models, transforms

ROOT = Path(__file__).resolve().parent
CLASSES = json.loads((ROOT / 'classes.json').read_text())
TOKEN = os.environ.get('ML_API_TOKEN', '')
MAX_BYTES = 20 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = 16_000_000
torch.set_num_threads(2)
model = models.resnet18(weights=None)
model.fc = nn.Linear(model.fc.in_features, len(CLASSES))
model.load_state_dict(torch.load(ROOT / 'sketch_model.pth', map_location='cpu', weights_only=True))
model.eval()
transform = transforms.Compose([transforms.Resize((224, 224)), transforms.Grayscale(num_output_channels=3), transforms.ToTensor(), transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])])
app = FastAPI(title='Teamspace sketch classifier')

def classify(data):
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data)) as img:
            if img.format not in ('PNG', 'JPEG') or max(img.size) > 8192:
                raise ValueError('unsupported image')
            rgba = img.convert('RGBA')
            rgb = Image.new('RGB', rgba.size, 'white')
            rgb.paste(rgba, mask=rgba.getchannel('A'))
    w, h = rgb.size
    side = max(w, h)
    left, top = (side-w)//2, (side-h)//2
    rgb = ImageOps.expand(rgb, (left, top, side-w-left, side-h-top), fill='white')
    with torch.inference_mode():
        probs = model(transform(rgb).unsqueeze(0)).softmax(dim=1)[0]
        scores, indices = probs.topk(min(3, len(CLASSES)))
    candidates = [{'class': CLASSES[i], 'confidence': float(s)} for s, i in zip(scores.tolist(), indices.tolist())]
    return {'mode': 'single_symbol', **candidates[0], 'predictions': candidates}

@app.get('/health')
def health():
    return {'status': 'ok', 'classes': CLASSES}

@app.post('/recognize')
def recognize(file: UploadFile = File(...), authorization: str = Header(default='')):
    if not TOKEN or not secrets.compare_digest(authorization.encode(), ('Bearer '+TOKEN).encode()):
        raise HTTPException(401, 'Unauthorized')
    data = file.file.read(MAX_BYTES+1)
    if not data or len(data)>MAX_BYTES:
        raise HTTPException(413, 'Invalid image size')
    try:
        return classify(data)
    except (OSError, ValueError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise HTTPException(400, 'Invalid PNG/JPEG image')
