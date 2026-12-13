from pathlib import Path
from typing import Optional, Union

import cv2
import numpy as np


class AboAttributeClassifier:
    """ABO ResNet18 multi-head classifier for color and material."""

    COLOR_CLASSES = ["beige", "black", "blue", "brown", "gold", "gray", "green", "ivory", "multicolor", "pink", "purple", "red", "silver", "white", "yellow"]
    MATERIAL_CLASSES = ["ceramic_stone", "leather", "metal", "plastic", "textile", "wood"]

    def __init__(self, model_path: Union[str, Path], device: str = "cpu", color_threshold: float = 0.65, material_threshold: float = 0.65) -> None:
        import torch
        from torch import nn
        from torchvision.models import resnet18

        self.torch = torch
        self.device = torch.device(device)
        self.color_threshold = color_threshold
        self.material_threshold = material_threshold
        checkpoint = torch.load(str(model_path), map_location="cpu", weights_only=False)
        state = checkpoint.get("state_dict", checkpoint)
        color_classes = checkpoint.get("color_classes", self.COLOR_CLASSES)
        material_classes = checkpoint.get("material_classes", self.MATERIAL_CLASSES)
        self.color_classes = color_classes
        self.material_classes = material_classes
        class MultiHeadResNet18(nn.Module):
            def __init__(self) -> None:
                super().__init__()
                self.backbone = resnet18(weights=None)
                features = self.backbone.fc.in_features
                self.backbone.fc = nn.Identity()
                self.category_head = nn.Linear(features, len(checkpoint.get("category_classes", range(8))))
                self.color_head = nn.Linear(features, len(color_classes))
                self.material_head = nn.Linear(features, len(material_classes))

            def forward(self, image):
                features = self.backbone(image)
                return self.category_head(features), self.color_head(features), self.material_head(features)

        self.model = MultiHeadResNet18()
        self.model.load_state_dict(state, strict=True)
        self.model.to(self.device).eval()

    @staticmethod
    def _preprocess(crop: np.ndarray):
        from PIL import Image
        from torchvision import transforms

        rgb = cv2.cvtColor(crop, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(rgb)
        transform = transforms.Compose([transforms.Resize(256), transforms.CenterCrop(224), transforms.ToTensor(), transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225])])
        return transform(image).unsqueeze(0)

    def predict(self, crop: np.ndarray) -> dict[str, dict[str, object]]:
        tensor = self._preprocess(crop).to(self.device)
        with self.torch.inference_mode():
            output = self.model(tensor)
        if isinstance(output, dict):
            color_logits, material_logits = output["color"], output["material"]
        else:
            _, color_logits, material_logits = output
        return {
            "color": self._result(color_logits, self.color_classes, self.color_threshold),
            "material": self._result(material_logits, self.material_classes, self.material_threshold),
        }

    def _result(self, logits, classes: list[str], threshold: float) -> dict[str, object]:
        probs = self.torch.softmax(logits, dim=1)[0]
        score, index = probs.max(dim=0)
        confidence = float(score.item())
        return {"value": classes[int(index.item())] if confidence >= threshold else "unknown", "score": round(confidence, 4)}
