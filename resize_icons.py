from PIL import Image
import os

source_image = "icon128.png"

if not os.path.exists(source_image):
    print(f"Error: {source_image} not found.")
    headers = [f for f in os.listdir('.') if f.endswith('.png')]
    if headers:
        print(f"Found PNGs: {headers}")
        source_image = headers[0] # Try the first one if icon128 is missing
    else:
        exit(1)

try:
    img = Image.open(source_image)
    print(f"Opened image: {source_image}, size: {img.size}, mode: {img.mode}")

    # Convert to RGBA just in case
    img = img.convert("RGBA")

    sizes = [(128, "icon128.png"), (48, "icon48.png"), (16, "icon16.png")]

    for size, filename in sizes:
        resized = img.resize((size, size), Image.Resampling.LANCZOS)
        resized.save(filename, "PNG")
        print(f"Saved {filename} ({size}x{size})")

except Exception as e:
    print(f"Failed to resize text: {e}")
