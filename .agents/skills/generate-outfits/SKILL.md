---
name: generate-outfits
description: Curate outfits from the local Wardrobe database and optionally generate modeled photos. Use for outfit ideas, styling suggestions, lookbooks, and modeled outfit images based on clothes already imported into Wardrobe.
---

# Generate Outfits

Select combinations from `data/library.json`. By default, return the selected garments and a brief reason for each combination. Generate and save modeled photos only when the user asks for images.

## Saved Wardrobe final

For a request such as “Сгенерируй финал Wardrobe <prefix>”, the user chose one exact outfit. Resolve the unique matching folder under `data/finals/`. Read its `look.json`, corresponding library records and `mannequin.png`. Skip curation, count questions and collection replacement. Use the imagegen skill and read the personal profile. Use the saved mannequin layout as the composition reference. Prioritize the person's face and front view and the original worn garment layers from `data/imported/` referenced by `sources`. If input slots are limited, prioritize the largest or most fit-sensitive pieces and describe remaining visible details precisely.

Generate one front-facing full-length 2:3 fitting portrait against a neutral warm studio backdrop. Include the styling guidance from [the outfit prompt](references/outfit-image-prompt.md) and preserve explicit wearer choices, fabric tension and fit issues. Briefly explain any styling change when delivering the image. Check against the photo layers. Save the reviewed output to the same folder as `result.png` so the app can show it. Preserve prior results unless explicitly asked to replace them. Explain any differences and label it as an illustration. Do not change the library or outfits collection for this task.

## Begin with the count

Ask `How many outfits would you like me to generate?` unless the user already provided a positive count. Do not choose a default silently.

Also obtain the intended season, occasions, dress codes, or styling direction when the user named them. Otherwise create a balanced everyday mix without blocking on more questions.

For text suggestions, complete steps 1 and 2, then return the combinations in chat. Skip the image generation steps and leave existing saved collections intact.

## Requirements

- Require `data/library.json` and enough tops and bottoms for the requested count.
- For modeled photos, read the built-in `imagegen` skill and run `node scripts/read-model-profile.mjs` from the repository root. Resolve profile errors before generation. If no photo is available, ask for a portrait or full-length reference.
- Keep every source garment and identity image local and unchanged.
- Never add `data/`, the identity reference, garment images, or generated photos to Git.
- Use only wardrobe items that exist in the current database and whose local assets resolve successfully.
- Select unique outfits. When photos are requested, deliver one accepted modeled photo per outfit.

## Parallel work

Use subagents when the user requests more than eight outfits or explicitly asks for parallel generation. Keep one main agent responsible for the complete wardrobe inventory, global combination uniqueness, garment-usage balance, manifest reconciliation, and final QA.

Assign each worker a disjoint set of outfit IDs plus the exact identity and garment reference paths. Require every worker to return the outfit ID, filled prompt, reference list, generated path, status, and visual-review notes. Never allow two workers to generate or write the same outfit ID. Run workers in waves when concurrency is limited, reconcile results after every wave, and resume only missing or failed IDs.

## 1. Inspect the wardrobe

Read `data/library.json`. Resolve `/api/import/library/FILENAME` assets to `data/imported/FILENAME`. Group items by:

- `upperbody` — tops
- `wholebody_up` — jackets and outer layers
- `lowerbody` — bottoms
- `accessories_up` — optional accessories
- `shoes` — optional shoes

Exclude items with `fitConcern: true` unless the user explicitly requests them. An unset flag does not confirm good fit. Use `photoFit.image` first and inspect the original under `sourceRefs` when assessing fit. Never infer an improved fit from an illustration. For photo collages use the local mannequin view. Generate a styled illustration only on explicit request.

Create checkerboard contact sheets of at most 12 garment cutouts and inspect them. Use both metadata and visual evidence; do not style from filenames or colors alone.

Use `fit:` and `посадка:` tags as observations about how a garment sat in a source photo or feedback from the wearer. When the user asks to avoid a fit issue, exclude garments with matching tags. If an observation affects an outfit you suggest, explain how, taking the shoes and layers into account. Treat missing fit tags as unknown fit.

If the wardrobe cannot support the requested number of genuinely distinct outfits, tell the user the maximum useful count and ask whether to continue with that number.

## 2. Curate the combinations

Each outfit must contain exactly one top and one bottom, with an optional jacket, shoes, and restrained accessory. Use these principles recovered from the established Wardrobe outfit workflow:

- Favor tonal or analogous color harmony for cohesion.
- Use complementary contrast selectively and keep one color or garment dominant.
- Let one graphic, pattern, texture, or saturated piece carry the statement.
- Balance visual weight and silhouette: pair fuller bottoms with a cleaner top; keep heavier layers over a simple base.
- Use outer layers to frame the base look, repeat a present color, or add one controlled contrast.
- Keep layered looks physically plausible and make every selected garment visibly identifiable.
- Diversify garment usage instead of repeatedly leaning on the easiest neutral pieces.

Cover a useful mix of the user’s requested contexts. Without specific direction, balance casual, smart-casual, warm-weather, layered, dark-tonal, and statement looks as the wardrobe permits.

Build `$WORK/outfits.json` with the final target count:

```json
{
  "version": 1,
  "outfits": [
    {
      "id": "navy-camel-classic",
      "name": "Navy & Camel Classic",
      "occasion": ["smart-casual", "office"],
      "garmentIds": ["import-...", "import-..."],
      "reason": "Deep navy and camel create controlled warm-cool contrast.",
      "setting": "a quiet warm-stone courtyard with restrained greenery",
      "image": "outfit-images/navy-camel-classic.png",
      "status": "planned"
    }
  ]
}
```

Use stable lowercase hyphenated IDs. Reject duplicate garment combinations even when names or settings differ.

## 3. Prepare references and prompts

For each garment below use the photo layer or an original crop. Never chain a rendered catalog card or an earlier outfit into a new generation. Preserve the visible fit issues and transfer the fit observations to the prompt. Label any generated photo as an illustration. If fit cannot be verified, say so.

Create one generation package per outfit:

1. All profile photos from `references[].file` in the returned order. Inspect each and confirm they show the same person.
2. Exact top cutout
3. Exact bottom cutout
4. Optional exact outer layer
5. Exact shoes and accessory cutouts when selected, one image per item

Insert the full profile `prompt` including its measurement guidance and number the garments consecutively after the person photos. Keep profile paths, measurements and filled prompts out of Git, outfit manifests and user-facing reports.

Read [references/outfit-image-prompt.md](references/outfit-image-prompt.md) and fill its template from the exact outfit record. Inspect every outer-layer reference before choosing the layered clause; never infer a zipper, buttons, placket, opening, or closure.

Rotate restrained warm, natural settings across the collection while keeping one cohesive editorial art direction.

## 4. Generate every outfit

Create one horizontal 16:9 modeled PNG per outfit with Imagegen. Save working outputs outside `data/` until they pass review. Attach every profile view and every selected garment in the order used by the prompt.

Generate in bounded batches when the collection is large. Track every outfit as `planned`, `generated`, `accepted`, or `failed`; resume only missing or failed IDs.

## 5. Verify and correct

Compare every output against the identity and all garment references. Inspect contact sheets of at most 12 modeled outfits, then open questionable images individually.

Require:

- recognizable identity, face, hair, age, build, and body proportions
- every selected garment present and recognizable
- exact garment color, material, fit, construction, graphics, logos, text, proportions, and closures
- no corrected or hidden fit issues compared with the source photographs
- complete head-to-shoes framing with readable outfit and realistic anatomy
- natural layering without invented openings or hidden inner pieces
- no unselected visible garments except plain neutral shoes or invisible basics when no shoes were selected
- no extra person, text overlay, watermark, product mockup, or synthetic AI polish

Regenerate identity drift, missing or redesigned garments, fake closures or text, anatomy failures, or cropped feet. Do not mark an outfit accepted based on plausibility alone.

## 6. Deliver locally

After all requested outfits pass:

1. Create `data/outfit-images/` if needed.
2. Copy each accepted PNG to `data/outfit-images/OUTFIT-ID.png`.
3. Set every accepted manifest image to `/api/import/outfits/OUTFIT-ID.png` only if the app exposes that endpoint; otherwise keep the repository-relative `outfit-images/OUTFIT-ID.png` path.
4. Atomically write the exact requested collection to `data/outfits.json`.
5. Reopen every copied file and verify that the count of images, unique outfit IDs, and accepted manifest records all equal the number the user requested.

Do not claim the current gallery displays outfits unless the app has an outfit route. The completed local assets and manifest are still the deliverable.

## Finish

Report the requested and completed count, output paths, any regenerated failures, and the styling mix. Display up to 12 modeled outfits in chat and point the user to the local folder for the rest.
