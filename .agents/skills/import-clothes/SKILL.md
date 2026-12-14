---
name: import-clothes
description: Extract unique garments from outfit or model photos, reconstruct clean transparent clothing cutouts, generate identity-preserving modeled editorial photos, and import approved items directly into this Wardrobe project's local JSON database. Use when a user asks Codex to add, ingest, extract, or import clothes from a folder of photos into Wardrobe, wants modeled photos for imported pieces, or wants finished wardrobe PNGs without using the in-app OpenAI import flow.
---

# Import Clothes

Turn photos of worn clothing into source-faithful transparent catalog PNGs, then add the approved results to the local Wardrobe database.

Import garment cards by default. Generate photos on the person only when the user requests modeled previews. Otherwise skip step 7, omit `modeledFile` and run the importer without `--modeled`.

## Inputs

Obtain the source-image folder unless the user already supplied it. Resolve relative paths from the repository root. Confirm this is the Wardrobe repository by checking for `package.json`, `scripts/import-job-api.mjs`, and `data/` in `.gitignore`.

For modeled photos, run `node scripts/read-model-profile.mjs` from the repository root. It resolves the named views in `data/model-references/`, the single-photo fallback and optional `data/measurements.json`. If no photo is available, ask for a clear portrait or full-length reference. Resolve profile errors before generating. Skip the profile entirely for cutout-only delivery.

Default to direct database import when the user asks to add clothes to Wardrobe. If they only request cutouts, ask for a new output-folder name instead and skip the database step.

## Rules

- Read and follow the built-in `imagegen` skill before generating or editing an image.
- Use the local photo extraction workflow below for worn clothes.
- Preserve every source image unchanged. When importing into Wardrobe, archive the input photos under `data/sources/<batch>/` before making working copies. Use a descriptive batch folder, preserve filenames, and leave the user's originals in place. Reuse identical copies. If a filename already exists with different content, use a unique batch folder. Keep these photos out of Git.
- Set `unworn: true` per manifest item when clearly photographed off the body. For these cards infer worn volume on the active reference, keeping cut, ease and wear. Support shoe uppers, tongues and laces over invisible feet, with seated heels and no exposed insoles. Ignore storage folds. Preserve observed fit when worn or uncertain. Keep the source layer untouched.
- Produce one clothing item per PNG, except an established matching pair such as shoes.
- Remove the wearer, skin, hair, mannequin, hanger, props, other layers, and scene.
- Preserve only source-supported color, material, silhouette, construction, pattern, and legible marks.
- Prefer omission over invented logos, text, pockets, seams, fasteners, hardware, or trim.
- Deduplicate only when source photographs establish that two appearances are the same physical item.
- Hold items whose defining construction cannot be recovered without substantial invention.
- Never place temporary crops, prompts, manifests, or QA files in `data/`.

## Parallel work

Use subagents for large source folders or more than eight generated items when the current environment supports them. Give each worker a disjoint set of source files or manifest slugs and require it to return the slug, prompt, reference paths, chroma path, modeled path, and visual-review notes.

Keep one main agent responsible for the global item inventory, physical-identity deduplication, manifest reconciliation, database write, and final contact-sheet QA. Never let two workers generate or write the same slug. Run batches in waves when concurrency is limited, and resume only missing or failed slugs.

## Temporary workspace

Work outside the repository data directory:

```bash
WORK="$(mktemp -d "${TMPDIR:-/tmp}/wardrobe-import.XXXXXX")"
mkdir -p "$WORK"/{source-jpg,crops,chroma,items,modeled,qa}
```

Keep all intermediate files under `$WORK`. Delete it only after delivery succeeds.

## Workflow

### 1. Inventory sources

Use `rg --files` first. Include JPEG, PNG, WebP, HEIC/HEIF, TIFF, BMP, and AVIF. Exclude `data/`, `dist/`, `node_modules/`, and `.git/`.

Create upright RGB JPEG working copies at quality 95 or better without upscaling. Make labeled contact sheets of at most 12 photos and inspect every sheet. Inventory every deliberately worn top, jacket, bottom, accessory, and pair of shoes.

### 2. Build the manifest

Write `$WORK/manifest.json` using this final shape:

```json
{
  "items": [
    {
      "slug": "navy-fair-isle-cardigan",
      "file": "navy-fair-isle-cardigan.png",
      "modeledFile": "navy-fair-isle-cardigan.png",
      "name": "Navy Fair Isle Cardigan",
      "part": "wholebody_up",
      "color": "#172033",
      "secondaryColor": "#f2efe6",
      "tags": ["knit", "fair isle", "zip"],
      "status": "accepted",
      "sourceRefs": ["data/sources/winter-tops/IMG_1284.jpg", "data/sources/winter-tops/IMG_1289.jpg"],
      "unknowns": []
    }
  ]
}
```

Use only these `part` values:

- `upperbody` — tops
- `wholebody_up` — jackets and outerwear
- `lowerbody` — bottoms
- `accessories_up` — accessories
- `shoes` — shoes

Use lowercase hyphenated slugs, six-digit hex colors, at most 12 short lowercase tags, and `null` when there is no genuinely distinct secondary color. Keep working records as `status: "generate"` or `status: "hold"`; change a record to `accepted` only after final QA. The import script ignores every non-accepted record.

Set `sourceRefs` to the repository-relative paths of the archived originals that show that item, using forward slashes. Multiple items may share one source photo. Use archived originals when reviewing a card or reassessing fit.

When the source shows the item being worn, add short tags for visible fit observations, including possible fit issues. Use the user's language and prefix each observation with `fit:` (English) or `посадка:` (Russian). Examples include `посадка: складки у щиколоток`, `посадка: натяжение в плечах` and `посадка: рукав закрывает кисть`. Describe what the photo shows. Treat pose, layering and hidden areas as limits on what you can infer. Include a reported issue such as pinching only if the user confirms it. Skip on-body fit tags when only an isolated garment or a generated preview is available. Use original worn photos as evidence for these tags and keep them out of the cutout prompt.

### 3. Extract worn clothes locally by default

For a person wearing clothes, run the following after archiving and preparing the manifest. Use `npm run fit:setup` once if the local model is missing.

```bash
npm run fit:build -- --manifest "$WORK/manifest.json"
```

Compare each PNG under `$WORK/items/` with its primary source. Check the shoulders, cuffs, waist, crotch, knees and hems where visible. Preserve wrinkles, tension, asymmetry, stacking, and visible poor fit. Empty spaces behind hands, a phone or other layers are expected. Keep those pixels transparent. Check for leaked skin, background and missing edges. If needed, choose a better source or add normalized exclusion polygons under `adjustment.exclude` and rerun. Hold ambiguous layers. Do not reconstruct missing pieces to pass QA.

In `$WORK/photo-manifest.json`, change only verified items from `review` to `accepted`. Preserve the generated `photoFit` data. Use this file in step 8 instead of the original manifest. Skip steps 4–6. Skip step 7 unless the user requested an illustration. For an existing item with archived sources, use the library workflow in README to retain its ID. Do not import it twice.

### 3a. Prepare focused references for isolated garments or explicitly requested illustrations

For each generated item, crop the strongest view with about 12% padding and preserve enough context to distinguish the target from underlayers. Add at most one complementary crop when it shows important construction unavailable in the primary view. Inspect labeled crop contact sheets before generation.

### 4. Generate evidence-bound cutouts

Use Imagegen with the primary crop and only a genuinely complementary second crop. Ask for the complete empty item centered on a perfectly uniform chroma background with generous padding and no shadow. State the exact source-supported construction and all uncertain details that must be omitted.

Default to `#00ff00`; use `#ff00ff` for green garments unless magenta is prominent. Otherwise choose a maximally distant saturated RGB key. Never use a key color present in the garment.

Save generated chroma images to `$WORK/chroma/SLUG.png`. Compare every result against its source before accepting it.

### 5. Remove the chroma background

Prefer the helper bundled with the built-in Imagegen skill:

```bash
python3 "${CODEX_HOME:-$HOME/.codex}/skills/.system/imagegen/scripts/remove_chroma_key.py" \
  --input "$WORK/chroma/SLUG.png" \
  --out "$WORK/items/SLUG.png" \
  --auto-key border \
  --soft-matte \
  --transparent-threshold 12 \
  --opaque-threshold 220 \
  --despill \
  --force
```

If removal damages the item, regenerate with a more distant key instead of forcing the matte.

### 6. Verify

For every final PNG, verify:

- PNG format with an RGBA alpha channel
- transparent corners and border
- visible content with padding and no clipped extremity
- no body part, underlayer, adjacent garment, prop, shadow, or chroma halo
- source-faithful category, proportions, color, material, construction, pattern, and marks
- exactly one output for every accepted manifest record

Inspect checkerboard contact sheets of at most 12 items and compare sensitive results individually with their source crops. Regenerate critical or major failures. Mark only passing records `accepted`.

### 7. Generate modeled photos

Read the profile JSON from the command above. Inspect all `references[].file` images and confirm they show the same person. Keep profile paths, measurements and filled prompts out of Git, saved manifests and user-facing reports.

For every accepted cutout, attach all person photos in the returned order to Imagegen, then the verified photo layer or original garment crop. Never use a generated card as the source for a second generation. Substitute the complete profile `prompt` below, including any measurement guidance. Set N to the number of person photos plus one. Save a horizontal 16:9 PNG as `$WORK/modeled/SLUG.png` and set `modeledFile` to `SLUG.png` in the manifest.

Use this generation brief:

```text
[PROFILE PROMPT]
Image [N]: exact garment to wear. Preserve [OBSERVED FIT ISSUES] including folds and tension. Never silently tailor or improve the fit.
Create a professional horizontal 16:9 editorial fashion photograph of this person wearing that exact clothing item.

Preserve the person's recognizable face, hair, age, build, skin texture, and body proportions. Preserve the featured garment precisely: color, material, fit, construction, pattern, graphics, logos, text, proportions, closure, and distinctive details. Do not redesign, simplify, replace, or reinterpret it.

Style the outfit for its occasion, proportions and fabrics. Respect explicit instructions and keep the source styling for a strict fit check. Otherwise choose zero, one or two small reversible changes only when they improve the overall look. For a casual woven shirt, consider rolling both long sleeves neatly to just below the elbows or opening one real collar button. For tailored trousers, consider a full tuck to show the waistband. With relaxed jeans, consider a small front tuck or leave the hem out. Only tuck a sufficiently long, flexible top. Never invent closures, roll short sleeves or tuck outerwear. Show realistic folded fabric, cuff thickness and natural fullness at the waist. Keep the original cut, body shape, fabric and all unrelated wrinkles. Never use styling to hide a visible or reported fit problem.

Use understated neutral supporting clothes that complete the outfit without covering or competing with the featured item. Keep the full featured item and every important detail visible. Use a natural pose with arms and accessories away from it.

Place the person in a tasteful real-world setting with warm professional natural light, realistic shadows, authentic skin and fabric texture, and restrained editorial color grading. Leave environmental breathing room for flexible cropping.

Avoid hidden garment details, invented closures, fake text or logos, extra statement pieces, crossed arms, bags or scarves covering the item, cropped item extremities, extra people, text overlays, watermarks, product-mockup styling, or synthetic AI polish.
```

Vary understated settings across a batch while keeping the identity and art direction cohesive. Compare each photo against all person views and the garment. Regenerate identity drift, altered proportions, garment redesign, blocked details, anatomy failures, or incorrect framing.

### 8. Import into Wardrobe

Show the user the accepted item count and names before writing when their original request did not explicitly authorize direct import. When direct import was requested, proceed after QA.

Run the bundled deterministic importer from the repository root:

```bash
node .agents/skills/import-clothes/scripts/import-to-wardrobe.mjs \
  --items "$WORK/items" \
  --modeled "$WORK/modeled" \
  --manifest "$WORK/manifest.json"
```

The script validates the cutouts and modeled PNGs, copies them into `data/imported/`, and atomically updates `data/library.json`. It derives stable UUIDs from cutout content, so rerunning an identical import updates metadata and modeled photos without creating duplicates.

Restart the dev server only if the running app does not pick up the database change, then verify the new item count at `/api/import/wardrobe` and visually inspect the gallery.

For cutout-only delivery, create the requested new child folder under the repository root and copy only accepted PNGs into it. Do not write the database.

## Standard mannequin cards

For the standardized Wardrobe workflow, keep the verified photographic layer and its ID as the source of fit evidence. For new imports requesting complete cards or updates to existing mannequin cards, use the imagegen skill and the instructions in README under “Front-view cards and final looks”. Use the active front profile as the pose reference when available. Keep the person invisible in the transparent clothing layer. Fall back to the empty mannequin if no profile is available. Generate one complete transparent front-facing garment per item from its photo mask. Repair gaps caused by phones, hands, and cropping. Preserve creasing, pulling, fabric and visible construction. Install with `npm run fit:cards -- path/to/cards.json` and verify shoulder, waist, cuff and ankle alignment in the browser. Do not replace `photoFit` with a generated image.

## Finish

Return the imported count, skipped/held items, absolute database path, and gallery verification result. For any requested generated views, label them as illustrations and never use them to judge fit. Display up to 12 final cutouts in chat. Mention any unrecoverable fragments briefly.
