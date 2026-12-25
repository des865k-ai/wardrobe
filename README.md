<div align="center">

# Wardrobe

A local wardrobe with photo-based garment cards and a mannequin for mixing outfits.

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
npm run fit:setup
npm run dev
```

### Photo fitting

The **Примерка** view can use an approved front-facing 1024 × 1536 profile photo as the base. Store its SHA-256 hex digest in `data/model-references/fitting-front.sha256` to enable this for `front.png`. Everyone with site access can then see the front photo. A missing or mismatched digest uses the schematic mannequin. Side and back images guide generation only. Frontal garment overlays approximate the pose. The **Фото** switch preserves the original masks.

### Front-view cards and final looks

Each garment can have a photographed layer (`photoFit`) and a generated full front view (`standardFit`). **Единый ракурс** uses standardized cards when available. **Фото** shows only the original masks. Compare fit there because image generation can alter wrinkles and hidden details. Positions are saved separately for each mode.

New browser imports start with local masks. To prepare complete cards in Codex, supply the original worn photograph, its mask and the active front view as pose reference. Request one transparent PNG per garment in the reference pose, with a level camera, natural volume, arms down and no visible body. Preserve the observed waist, hip, crotch, thigh and leg fit, length, folds, tension, asymmetry and any visible fit problems; do not idealize or tailor the garment or body. Treat hidden details as uncertain. Review before installing. In a private JSON file map each library ID to `{"file":"path/to/card.png","target":[200,354,454]}`. Optional target entries specify the center X, top and height of the visible garment on the 400 × 900 stage. Run `npm run fit:cards -- path/to/cards.json`. The installer accounts for transparent margins and preserves the original masks and IDs.

When installing long trouser cards, `fit:cards` also builds a portrait layer if the active front photo matches the private calibration in `WARDROBE_DATA_DIR/trouser-profile.json`. The calibration uses coordinates on the 400 × 900 stage: `front` is the approved photo digest, `center` and `hipWidth` set the hip position and width, and `waist`, `fork` and `hem` are vertical landmarks. Each row of `legs` is [y, left leg outer x, left leg inner x, right leg inner x, right leg outer x], in increasing y order. Optional `items[id].waist` and `items[id].hem` record a different rise or length observed on the wearer. Set `items[id].preserveSilhouette` to true when preserving a close-fitting garment is more important than expanding it to the portrait. Check the overlay in «На модели» after installation. Recalibrate if the front portrait changes.

Mark off-body sources with **Снято без примерки** during import or in the editor. On the next generation, use the profile to fill these items with natural volume while preserving cut, ease and wear. Follow each saved look's `fitInstructions` alongside its original sources. Keep observed fit for worn items. Changing this flag does not regenerate saved images.

For shoes, match the camera angle and outward toe directions of the front profile. Show both shoes as worn, with foreshortened toes and visible front sole edges. Avoid overhead views and visible insoles. Leave a clear vertical gap through the center of the transparent PNG. Check both ankles and toes with and without trousers.

After choosing a top and bottom, optionally add shoes. **Сохранить для Codex** stores a snapshot and the selected source filenames under `data/finals/<id>/`. Use the displayed request in the project chat. This local action does not start a background job. The first generated `result.png` in that folder appears under **Финалы** when refreshed. Anyone with access to the shared app can see these portraits. **Создать через API** is available only with an API key and a personal reference. It sends the layout, profile and original photo layers in one image edit.

### Photo cards and mannequin

The default browser import runs on the local CPU. Setup downloads the [SegFormer clothes ONNX model](https://huggingface.co/Xenova/segformer_b2_clothes) once (110 MB) and verifies its SHA-256. No API key or personal profile is required. Upload an upright photo of one person in JPG, WebP or PNG. Check each detected layer before approving. The three groups are upper clothing, bottoms and shoes. Layered items can merge and skin, props or background may be misclassified. Use another view if the crop is incomplete. Approving archives the original under `data/sources/browser/`.

The mask keeps the photographed fabric at up to 2000 px on the long side of the upright frame. Occlusions remain gaps. The **Манекен** tab overlays these layers on a schematic figure. Garments from the same full-length shot share one transform. Across photos scale and placement are approximate. Adjust the sliders per item in the browser. This is a flat collage and cannot predict fit or interactions between layers. Use **Плохая посадка** and Save to exclude a piece from default selection and outfit suggestions. The flag is saved in the shared catalog. Other edits and placement sliders are browser-local.

To add photo layers to existing records with archived `sourceRefs`, run `npm run fit:build`, inspect `data/fit-review/`, then run `npm run fit:build -- --write`. Add `--refresh` to reprocess existing layers. Legacy illustrations and IDs are preserved. Optional `data/fit-adjustments.json` maps item IDs to a zero-based `view`, an array `exclude` of polygons made of normalized [x, y] points, and `placement` [centerX, topY, height] in the mannequin's 400 × 900 coordinates. Keep all local assets out of Git.

The optional studio importer requires `OPENAI_API_KEY` in `.env` and at least one personal reference photo. Selecting it sends the original clothing photograph and, when available, the front profile to OpenAI to produce a front-facing garment illustration. Compare its generated fit and details with the original; the result cannot guarantee the actual fit. The local photo importer does not generate this illustration.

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

For this wardrobe, Codex studio cards are the default when adding clothes: use the built-in image generation tool, the original worn photograph and the active front profile. No separate API key is required. Compare each transparent, front-facing generated card with the original and preserve its observed fit; install it as `standardFit` while retaining the photo layer. Generation is initiated in the Codex chat, not automatically by the web app. The web app’s local importer only creates photo masks. Keep personal references and source photos outside the project, using `WARDROBE_DATA_DIR` for private data.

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

- Extracts on-body photo layers with local segmentation
- Combines photo layers on a mannequin
- Supports optional studio illustrations with the OpenAI Responses and Images APIs
- Keeps originals, jobs, generated images, and the JSON database local in `data/`
- Supports drag, drop, paste, editing, review, regeneration, and approval

## Configuration

| Variable | Default |
| --- | --- |
| `OPENAI_API_KEY` | Studio mode only |
| `OPENAI_VISION_MODEL` | `gpt-5.4-mini` |
| `OPENAI_IMAGE_MODEL` | `gpt-image-2` |
| `OPENAI_IMAGE_QUALITY` | `high` |
| `WARDROBE_MODEL_REFERENCE` | `data/model-reference.png` |
| `WARDROBE_DATA_DIR` | `data` |
| `WARDROBE_HOST` | `127.0.0.1` |

## License

[MIT](LICENSE)
