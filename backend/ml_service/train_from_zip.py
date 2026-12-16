import os
import json
import shutil
import random
import zipfile
from pathlib import Path

import torch
import torch.nn as nn
import torch.optim as optim
from torchvision import datasets, transforms, models
from torch.utils.data import DataLoader
from PIL import Image, ImageOps

ZIP_PATH = "dataset.zip"  # Укажи точное имя твоего архива
EXTRACT_DIR = "extracted_raw"
DATASET_DIR = "prepared_dataset"
BATCH_SIZE = 16
EPOCHS = 25
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")

# 1. Распаковка и автоматическое разделение на train (80%) и val (20%)
if os.path.exists(EXTRACT_DIR):
    shutil.rmtree(EXTRACT_DIR)
if os.path.exists(DATASET_DIR):
    shutil.rmtree(DATASET_DIR)

with zipfile.ZipFile(ZIP_PATH, 'r') as z:
    z.extractall(EXTRACT_DIR)

# Находим папку manual-v1, где лежат папки с классами
base_path = Path(EXTRACT_DIR) / "team-workspace-ml-datasets" / "examples" / "recognition" / "manual-v1"

random.seed(42)
for class_dir in base_path.iterdir():
    if not class_dir.is_dir():
        continue
    
    images = [f for f in class_dir.glob("*.png")]
    if not images:
        continue
        
    random.shuffle(images)
    split_idx = int(len(images) * 0.8)
    train_imgs, val_imgs = images[:split_idx], images[split_idx:]
    
    for subset, subset_imgs in [("train", train_imgs), ("val", val_imgs)]:
        target_dir = Path(DATASET_DIR) / subset / class_dir.name
        target_dir.mkdir(parents=True, exist_ok=True)
        for img_path in subset_imgs:
            shutil.copy(img_path, target_dir / img_path.name)

# 2. Обработка прозрачного фона и приведение к квадрату без искажений
def pil_loader_white_bg(path: str) -> Image.Image:
    with open(path, "rb") as f:
        img = Image.open(f)
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            img = img.convert("RGBA")
            bg = Image.new("RGB", img.size, (255, 255, 255))
            bg.paste(img, mask=img.split()[-1])
            return bg
        return img.convert("RGB")

class SquarePad:
    def __call__(self, image):
        w, h = image.size
        max_wh = max(w, h)
        p_left = (max_wh - w) // 2
        p_top = (max_wh - h) // 2
        p_right = max_wh - w - p_left
        p_bottom = max_wh - h - p_top
        return ImageOps.expand(image, (p_left, p_top, p_right, p_bottom), fill=(255, 255, 255))

train_transform = transforms.Compose([
    SquarePad(),
    transforms.Resize((224, 224)),
    transforms.RandomAffine(degrees=15, translate=(0.1, 0.1), scale=(0.85, 1.15), fill=(255, 255, 255)),
    transforms.Grayscale(num_output_channels=3),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
])

val_transform = transforms.Compose([
    SquarePad(),
    transforms.Resize((224, 224)),
    transforms.Grayscale(num_output_channels=3),
    transforms.ToTensor(),
    transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])
])

train_dataset = datasets.ImageFolder(f"{DATASET_DIR}/train", transform=train_transform, loader=pil_loader_white_bg)
val_dataset = datasets.ImageFolder(f"{DATASET_DIR}/val", transform=val_transform, loader=pil_loader_white_bg)

print(f"Найдено классов ({len(train_dataset.classes)}): {train_dataset.classes}")
print(f"Картинок для обучения: {len(train_dataset)}, для проверки: {len(val_dataset)}")

with open("classes.json", "w", encoding="utf-8") as f:
    json.dump(train_dataset.classes, f, ensure_ascii=False)

train_loader = DataLoader(train_dataset, batch_size=BATCH_SIZE, shuffle=True)
val_loader = DataLoader(val_dataset, batch_size=BATCH_SIZE)

# 3. Обучение ResNet18
model = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)
model.fc = nn.Linear(model.fc.in_features, len(train_dataset.classes))
model = model.to(DEVICE)

criterion = nn.CrossEntropyLoss()
optimizer = optim.Adam(model.parameters(), lr=3e-4)

best_acc = 0.0
for epoch in range(EPOCHS):
    model.train()
    for images, labels in train_loader:
        images, labels = images.to(DEVICE), labels.to(DEVICE)
        optimizer.zero_grad()
        loss = criterion(model(images), labels)
        loss.backward()
        optimizer.step()

    model.eval()
    correct, total = 0, 0
    with torch.no_grad():
        for images, labels in val_loader:
            images, labels = images.to(DEVICE), labels.to(DEVICE)
            _, predicted = torch.max(model(images), 1)
            total += labels.size(0)
            correct += (predicted == labels).sum().item()

    acc = correct / total
    print(f"Epoch {epoch+1:02d}/{EPOCHS} | Точность на проверке: {acc:.2%}")
    if acc >= best_acc:
        best_acc = acc
        torch.save(model.state_dict(), "sketch_model.pth")

print(f"\nГотово! Лучшая точность: {best_acc:.2%}. Файлы sketch_model.pth и classes.json сохранены.")
