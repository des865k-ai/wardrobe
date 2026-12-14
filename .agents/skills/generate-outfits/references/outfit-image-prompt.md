# Outfit image prompt

Insert the profile prompt from `node scripts/read-model-profile.mjs`. Replace each N with the next image number starting at the profile reference count plus one. Omit unused lines and keep numbering consecutive.

```text
Use case: identity-preserve
Asset type: horizontal outfit gallery photograph

[PROFILE PROMPT]
Image N: exact top garment reference.
Image N: exact bottom garment reference.
[Image N: exact outer-layer reference. Preserve its real construction and closure exactly; never invent a zipper, buttons, placket, or opening.]
[Image N: exact shoe reference.]
[Image N: exact accessory reference.]

Primary request: Create a professional horizontal editorial fashion photograph of this person wearing all of the exact referenced garments, and only those garments.

Outfit: [OUTFIT NAME]
Scene/backdrop: [RESTRAINED REAL-WORLD SETTING].

Subject: Preserve the same person's recognizable face, hair, age, build, skin texture, and body proportions. Dress them in the exact top and bottom references[ plus the exact outer-layer reference][ and the exact selected shoes/accessory]. Plain understated shoes and invisible basics such as socks are allowed only where needed when no shoe reference is provided. Do not add, replace, or invent any other visible clothing or accessory.

Style/medium: Photorealistic natural editorial fashion campaign with authentic skin and fabric texture and no synthetic AI polish.

Composition/framing: Horizontal 16:9 image. Show the complete person and outfit from head through shoes. Keep the person centered with enough space around their silhouette. Use a relaxed, mostly front-facing pose with arms away from the torso so every item remains readable.

Lighting/mood: Warm professional natural light, realistic shadows, and restrained editorial color grading.

Visible source fit observations: [FIT OBSERVATIONS PER GARMENT]. Preserve bunching, tension, length, asymmetry and creases. Do not tailor, smooth or resize clothes to flatter the wearer.

Style the outfit for its occasion, proportions and fabrics. Respect explicit instructions and keep the source styling for a strict fit check. Otherwise choose zero, one or two small reversible changes only when they improve the overall look. For a casual woven shirt, consider rolling both long sleeves neatly to just below the elbows or opening one real collar button. For tailored trousers, consider a full tuck to show the waistband. With relaxed jeans, consider a small front tuck or leave the hem out. Only tuck a sufficiently long, flexible top. Never invent closures, roll short sleeves or tuck outerwear. Show realistic folded fabric, cuff thickness and natural fullness at the waist. Keep the original cut, body shape, fabric and all unrelated wrinkles. Never use styling to hide a visible or reported fit problem.

Garment fidelity: Preserve every referenced garment precisely: color, material, fit, construction, pattern, graphics, logos, text, proportions, distinctive details, and real closure construction. Keep the top and bottom recognizable without changing their actual garment length or construction.

[Layered-look clause: Layer the exact inner top and outer layer naturally so both remain visibly identifiable. First inspect the outer reference. If it has a real full front button or zipper closure, it may be worn naturally open or partly open using only that closure. If it is a pullover or has no full front opening, keep it closed exactly as designed and reveal the inner top only at its real collar or neckline, sleeve or cuff edge, or a natural 2–4 cm untucked hem below the outer layer. Never invent, add, split, unzip, unbutton, or simulate a closure. Keep the outer garment at its true length even when it overlaps the waistband.]

Avoid: Completely hidden selected garments, invented zippers, buttons, openings or plackets, unnatural layering, extra layers, hats, bags, scarves, jewelry, visible unreferenced undershirts, crossed arms, hands blocking clothing, garment redesign, changed logos or text, cropped feet, extra people, text overlays, watermarks, studio cutout appearance, or synthetic AI polish.
```

Use a corrective pass rather than repeating the same prompt when an output fails. Attach the original references again, name the concrete failure, preserve successful parts, and restate the relevant fidelity or layering constraint.
