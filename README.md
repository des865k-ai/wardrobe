<div align="center">

# Wardrobe

Your clothes, extracted and organized with gpt-image.

[![License: MIT](https://img.shields.io/badge/license-MIT-191919?style=flat-square)](LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-191919?style=flat-square)](package.json)

[See the original post →](https://x.com/thijs/status/2076812846793650485)

</div>

![Wardrobe gallery](docs/screenshots/gallery.png)

![Modeled wardrobe editor](docs/screenshots/editor.png)

## Quick start

```bash
git clone https://github.com/tandpfun/wardrobe.git
cd wardrobe
npm install
cp .env.example .env
npm run dev
```

The browser importer requires `OPENAI_API_KEY` in `.env` and at least one personal reference photo. The bundled Codex skills can use the same profile independently.

Open [localhost:5173](http://localhost:5173).

## Home network access

Set `WARDROBE_HOST` in `.env` to the computer's LAN IP address. Build and serve the app with:

```bash
npm run build
npm run preview
```

From a device on the same network, open `http://<LAN-IP>:4173`. If your firewall blocks the connection, allow inbound TCP port 4173 from your home subnet. The app shares one wardrobe with everyone who can reach it, so keep the port off the public internet.

Keep the `data/` folder in the project directory. Codex can populate the catalog there while the browser's API importer is disabled.

## Personal profile

Put photos of the same person in `data/model-references/`. Use one file per view, in PNG, JPG, JPEG or WebP format. Any subset works. The order below determines how the photos are attached.

| File example | Purpose |
| --- | --- |
| `face.jpg` | Clear portrait for face and hair |
| `front.jpg` | Full-length front view for silhouette and relative lengths |
| `side.jpg` | Full-length side view for posture and depth |
| `back.jpg` | Full-length back view for shoulders and hips |

If there are no named views, Wardrobe uses `WARDROBE_MODEL_REFERENCE` (default `data/model-reference.png`). Other filenames in the folder are ignored.

Optionally save this template as `data/measurements.json`. Enter positive numbers in centimetres. Omit unknown measurements or leave them as `null`. Chest, waist and hips are circumferences. Measure the inseam from crotch to floor.

```json
{
  "heightCm": null,
  "chestCm": null,
  "waistCm": null,
  "hipsCm": null,
  "shoulderWidthCm": null,
  "inseamCm": null
}
```

The profile folder and measurements follow `WARDROBE_DATA_DIR`. Refresh the browser after editing them. New modeled previews and outfits send the selected person photos and supplied measurements to the image model as visual guidance. Actual fit may differ. Garment detection and cutout generation use only the source clothing images. Keep your profile under the Git-ignored `data/` directory.

## Import with Codex

The bundled Codex skills import clothes from photos and select complete outfits from your catalog. Ask for modeled photos when you want visualizations.

```text
$import-clothes Import the clothes from ~/Pictures/outfits, create modeled photos, and add them to this wardrobe.
$generate-outfits Create modeled outfit ideas from my wardrobe.
```

Open the cloned repo in Codex and run either prompt. The import skill reviews the cutouts and writes to `data/library.json` and `data/imported/`. The outfit skill uses the catalog's categories, colors, tags and garment images to suggest combinations. If you ask for modeled images, the skills use your profile and the garment images to generate previews in 16:9.

### For agents

If you are setting up Wardrobe for a user, ask how they want to import their clothes:

- **Codex:** Ask for a folder or camera-roll location and check the personal profile, then follow [the bundled import skill](.agents/skills/import-clothes/SKILL.md). Afterward, offer to create a requested number of modeled looks with [the outfit-generation skill](.agents/skills/generate-outfits/SKILL.md).
- **Web UI:** Help the user configure their own `OPENAI_API_KEY` and personal profile, then let them import through the app.

## What it does

- Detects every garment in a photo with the OpenAI Responses API
- Extracts clean product cutouts with the OpenAI Images API
- Generates an optional modeled editorial preview
- Keeps originals, jobs, generated images, and the JSON database local in `data/`
- Supports drag, drop, paste, editing, review, regeneration, and approval

## Configuration

| Variable | Default |
| --- | --- |
| `OPENAI_API_KEY` | Required |
| `OPENAI_VISION_MODEL` | `gpt-5.4-mini` |
| `OPENAI_IMAGE_MODEL` | `gpt-image-2` |
| `OPENAI_IMAGE_QUALITY` | `high` |
| `WARDROBE_MODEL_REFERENCE` | `data/model-reference.png` |
| `WARDROBE_DATA_DIR` | `data` |
| `WARDROBE_HOST` | `127.0.0.1` |

## License

[MIT](LICENSE)
