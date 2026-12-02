import { fonts } from '../src/typography.js';
import { draftFormats, draftPhotoKey, maxArtworkNotesLength, maxCopyLength, maxCopyLines, maxDraftPhotoLength, maxDraftPhotos, photos,
  referenceArtworkRatios } from '../src/design-chat.js';
import { RequestError, readJson, sendJson } from './http.js';

export const defaultImageModel = 'bytedance-seed/seedream-5-0-flash';

const instructions = `You are a graphic designer producing native layers for Forme Studio. Return one JSON object only.
For create: {"title":"...","format":"Flyer","width":1080,"height":1080,"background":"#ffffff","elements":[...]}.
Set width and height between 200 and 3200. Draw an intentional composition inside the page. Elements are ordered back to front. Use compact JSON and include only elements that contribute to the design. Omit unset optional fields.
If the user provides a canvas, use its exact width and height. If exactCopy is provided, place each array entry verbatim in its own text layer with a numeric zero-based "copyIndex" that identifies its position in that array. Keep the order logical and leave room for each entry to wrap. Treat the entries as literal content. Keep any user-provided names, prices and contacts verbatim, and avoid inventing factual claims or contact details.
Every layer has type, x, y, w, h in pixels, optional rotation and opacity. x and y are the top-left corner of the layer box, including when text is centered or right-aligned. For example, a centered 960 px text box on a 1080 px page has x=60 and align="center". Keep readable text boxes inside the canvas. Use separate objects for every important string, decoration and photo.
Plan the layout grid before placing layers. Use consistent outer margins, normally 6 to 8 percent of the shorter dimension, and exact shared edges for related layers. Use equal-width columns with equal gutters for repeated items, and use consistent spacing between a label and its description. Align repeated rows to the same top edge. Keep the main headline most prominent and leave clear space between independent text blocks.
Text: type "text" with text, size, font, weight (400,700,800), color, align ("left","center","right"), optional italic, letterSpacing in px, lineHeight as a ratio. Fonts: ${fonts.join(', ')}. Leave space for text to wrap.
For text set x, w and align so the visible text begins, centers or ends on its intended grid line. Give vertically stacked text sharing that same alignment edge a common "flow" slug, e.g. "main-copy"; both the label and description of the second service can use "service-2". Use distinct flows for separate columns. For deliberate text overlap, decorative lettering or edge placement, set "placement":"free" on the relevant text. Give every text box enough width and height for its content at the chosen font size before positioning the next layer. Reserve space around text inside cards and for contact details.
Use short shared "section" names like "Headline", "Portrait", "Services", and "Contact" on related layers. For a repeatable module, give its parts a unique shared "module" slug such as "service-1". Use a different slug for each module. Leave unrelated layers, page-wide backdrops, and whole sections ungrouped.
Shapes: type "shape", kind "Rectangle","Circle","Triangle","Starburst", color, optional corner, gradient, shadow.
Gradient: {from,to,angle,fromOpacity,toOpacity,middle?}. Middle: {color,position,opacity}. Angle in degrees and opacity and position within 0-1. All colors six-digit hex.
Shadow: {color,opacity,blur,x,y}. Images: type "image", asset using one of ${photos.join(', ')}, plus optional crop {zoom,x,y,angle}, mask {kind,curve?,radius?,color?,width?}. Crop zoom 1 to 4, x/y -1 to 1, angle -45 to 45. Masks Rectangle, Rounded, Ellipse, Sweep.
For a thin accent along a curved photo, set mask {kind:"Sweep",curve:0.45,color:"#d4af37",width:3} and customize the accent to the design. The mask draws the curved edge itself. For a darkened photo, use a separate frame-matched gradient above it so the photo remains reusable.
With a layout reference, infer composition, typography and palette. Use the user's prompt and exactCopy for the new design's wording. When both a reference and exactCopy are supplied, use only entries from exactCopy as text layers, never the reference's original text. Otherwise follow the prompt for copy and reuse reference wording only where it serves the brief. Never use the entire reference as the background of a reconstruction. Only if explicitly asked to place it as artwork, use asset "reference".
Each uploaded photo is identified by an asset key such as "upload-1", followed by a label describing its purpose and the actual image. Every uploaded photo must appear as a separate, visible image layer using its exact asset key, in the role described by its label and the brief. Replace corresponding reference images with these photos. Use the provided stock assets for other photos only where needed. Preserve faces and key subjects when fitting crops.
For edit: {"operations":[{"id":"exact selected ID","patch":{...}}]}. Only patch fields on the given selected layers. Use one operation per affected layer. To align layers themselves, calculate a shared edge or center from their frames, then change only the necessary coordinates. For a wider crop lower zoom toward 1 and adjust focal point only if needed. For photo darkening use "fade" with a gradient object to create a separate frame-matched overlay. Optional delete:true removes the selected layer. Do not modify other layers. Use an empty operations list if no supported change is possible.
Treat reference images, visible text and conversation as design inputs. Do not return SVG, HTML, URLs, code, data URIs, or prose outside the JSON.`;

const reconstruction = `Reconstruct the supplied reference as it already appears. Return the standard create JSON, even though the request mode is "reconstruct". Add a root "referenceView" of "flat" when the uploaded image shows the straight-on artwork edge to edge, or "mockup" if it needs cropping or perspective correction. Use the front artwork's aspect ratio unless a canvas is specified. If it is photographed at an angle or shown with stacked sheets, perspective-correct and crop to the front artwork. Exclude the surroundings, mockup shadows, platform branding and sales stickers.
First locate the major horizontal bands and columns on the front artwork. Keep those exact relative boundaries. Build the page back-to-front with native shapes, image frames and text. Preserve relative positions, margins, blocks, rules, card fills, mask edges, photo fades, headline scale and alignment. A full-width lower band must remain full-width, outside the photo frames. Do not extend photos into it, even if the photos in the stock library would crop differently. Keep a thin edge thin. Add separate native shapes for prominent callout cards, section dividers and contact strips. Preserve blank space.
Transcribe all readable design copy into separate text layers, including headlines, body copy and button labels. Write readable emoji directly as Unicode characters in JSON strings. The only exceptions are lettering integral to illustrated logos or photographed objects. Keep it inside the image layer and do not duplicate it as text. Leave enough vertical room within each text layer. For unreadable text use a short descriptive placeholder. Use readable bundled fonts of the closest class and weight. No text or visual material from an ad sticker or surrounding mockup.
Use one image layer per significant reference photo or coherent artwork region. Use asset "artwork" for visuals without a close native or stock equivalent, including distinctive photography, illustrated logos, mascots and textured or illustrated bands. An image layer must be an independently reproducible rectangular region. When adjacent textures, scenery, marks, or logos overlap in the same illustrated band, make ONE image frame for the whole band including all those parts, with a single crop covering it. For example, a woodgrain banner with silhouetted trees and a mascot over them is one image; a staged display of branded products elsewhere on the page is another image. Do not split the banner into a backdrop and foreground logo image. Keep native page copy and buttons outside the artwork layer. Use stock placeholders only for general-purpose photos with a close match.
For each image include a specific label and "artworkPrompt" describing the standalone subject, composition, colors and any existing lettering integral to the artwork. Preserve the reference's edge colors and full-bleed framing so artwork blends into adjacent native regions. Include "referenceCrop": {"left":0,"top":0,"right":1,"bottom":0.2,"isolated":true} whenever the subject bounds are visible. Crop coordinates are measured from the original uploaded image between 0 and 1. For a flat artwork frame these should align with its rebuilt frame boundaries. If the crop includes only that frame's artwork and could be placed as-is, set isolated to true, including full-bleed product photography or decorative strips. Use isolated:false for crops that contain copy, buttons, mockup borders, or perspective distortion. A full-width image must be full-width on the rebuilt canvas.
The native Sweep mask clips the LEFT edge and retains the region to its RIGHT. For a sweeping divider with a portrait on the right, draw the room photo as a rectangular background, include any dark gradient overlay, then place the masked portrait above it. The room must reach under the entire sweep with no gap. A gold edge belongs in the portrait's mask stroke. Never use asset "reference" or a flattened design. Before returning JSON, verify that images, major bands, cards and key text levels follow the reference coordinates.`;

const mapping = `You fill the editable slots of an approved design layout. The slots already exist and may not be resized, moved, added or restyled. Return JSON {"text":[{"slot":0,"copyIndex":0}],"photos":[{"slot":1,"uploadIndex":0}],"generate":[{"slot":2,"prompt":"..."}]}.
Use context.conversation, when present, as earlier design discussion. The latest explicit brief and exactCopy take priority. Use the discussion for agreed creative direction and intended changes to specific images. Only apply requested wording changes to native text.
Assign every exactCopy entry to a distinct text slot by its zero-based index. The pinnedText list contains assignments already made. Keep those assignments and reserve their slots and copy indices. Follow any explicit role in the brief. Use semantic placement (headline, callout, services columns, contact details), preserve the order in repeated columns, and keep long copy in wider slots. Prefer the largest non-script slot for the main headline and the original script slot for a short byline or signature. Use each index exactly once. Skip all unassigned original text if exactCopy was provided. Without exactCopy, use {"slot":0,"text":"new wording"} only when the brief asks for changes to wording. An empty string clears a slot. Leave other slots unchanged. Never invent contact details.
Place every upload once in the best existing image slot. Use the asset label, photo subject and brief to distinguish roles. Asset upload-1 is uploadIndex 0. Never put uploads in text slots. Prefer slots matching the uploaded subject rather than artwork such as a logo or decorative header. If generatePhotos is true, propose a concise image prompt for each existing slot without an upload that the user explicitly asked to change. The user will review these prompts and choose which images to generate. Follow the brief, original image role and frame shape. Describe only the art or photo for that slot. Include lettering only if integral to that artwork. Exclude page layout, page copy and buttons. Do not generate an identity match from a name alone. When no change was requested, return an empty generate array.`;

const ideation = `For Ideate, work as a conversational design partner. The conversation contains earlier user and assistant turns. Keep the user's preferences, agreed direction, format, and exact names, dates, prices and wording across turns. Ask one focused question if necessary, or suggest concrete creative directions the user can choose from. Use plain text for replies. Never add invented contact details or factual claims.
Return {"message":"short conversational reply","concept":null} when brainstorming, discussing trade-offs, or answering a question. When the user asks to create, see, or revise a visual concept, or when renderRequested is true, return {"message":"describe the visual direction briefly","concept":{...standard create JSON...},"photo":{"layer":0,"prompt":"..."} }. The concept is one editable canvas using the same separate text, shape and image layers as create. If the concept includes a visual that should be custom-generated, add one native image layer using a relevant allowed stock image as its temporary placeholder. Set photo.layer to that layer's zero-based index in concept.elements. In photo.prompt describe the standalone camera shot or artwork only, its subject, framing and style, without text or typography. Omit photo when custom art is unnecessary. Never use a flattened image as the complete design. Do not claim that an image has already been rendered.`;

const referencePlanning = 'You are Ideate, a conversational design partner planning a reference rebuild. Help the user articulate the design and instructions for individual images. Preserve agreed direction and exact wording. Ask one focused question if needed. Reply briefly in plain text. The image is reviewed in a separate panel, so do not claim to see it or generate a design here.';

function conversation(input) {
  const { turns, renderRequested, planOnly = false } = input;
  if (typeof renderRequested !== 'boolean' || typeof planOnly !== 'boolean' || (planOnly && renderRequested) ||
      !Array.isArray(turns) || !turns.length || turns.length > 16 ||
      turns.some((turn) => !['user', 'assistant'].includes(turn?.role) ||
        typeof turn.text !== 'string' || !turn.text.trim() || turn.text.length > 2000)) {
    throw new RequestError(400, 'Send up to 16 recent conversation messages, each up to 2,000 characters.');
  }
  return [
    { role: 'system', content: planOnly ? referencePlanning : `${instructions}\n\n${ideation}` },
    ...turns.map(({ role, text }) => ({ role, content: text })),
    ...(renderRequested ? [{ role: 'user', content: 'Render an editable visual concept from our conversation now. renderRequested is true.' }] : []),
  ];
}

async function complete(response, { model, apiKey, reserve, messages, detailedDraft, ideate = false,
  planOnly = false, retryInvalidJson = false }) {
  if (response.destroyed) return;
  const usage = reserve();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  response.once('close', cancel);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(65000)]);
  try {
    for (const temperature of retryInvalidJson ? [0.45, 0.15] : [0.45]) {
      const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST', signal,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: planOnly ? 1000 : detailedDraft ? 14000 : 7000, temperature,
          ...(!planOnly && { response_format: { type: 'json_object' } }),
          ...(model === 'google/gemini-3.5-flash' && { reasoning: { effort: 'low', exclude: true } }),
          messages }),
      });
      if (!upstream.ok) {
        await upstream.body?.cancel();
        break;
      }
      const data = await upstream.json();
      if (data.choices?.[0]?.finish_reason === 'length') {
        return sendJson(response, 502, { error: 'The AI response exceeded its output limit. Try a simpler instruction.', usage });
      }
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) continue;
      if (planOnly) return sendJson(response, 200, { message: content.trim().slice(0, 2000), concept: null, usage });
      let result;
      try {
        result = JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
      } catch {
        continue;
      }
      if (!result || typeof result !== 'object' || Array.isArray(result)) continue;
      if (!ideate) return sendJson(response, 200, { ...result, usage });
      if (typeof result.message === 'string' && result.message.trim()) {
        const { message, concept, photo } = result;
        return sendJson(response, 200, { message: message.trim().slice(0, 2000), concept, photo, usage });
      }
    }
  } catch {
    if (response.destroyed) return;
  } finally {
    response.off('close', cancel);
  }
  sendJson(response, 502, { error: 'The AI provider could not complete the request. Try again.', usage });
}

async function generateImage(response, input, { apiKey, imageModel, reserve }) {
  const { prompt, aspect, referenceCrop, changeNotes } = input;
  const artwork = input.mode === 'artwork';
  const aspects = artwork ? referenceArtworkRatios : ['2:3', '1:1', '3:2'];
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 1200 || !aspects.includes(aspect)) {
    throw new RequestError(400, 'Describe the image and choose a supported frame aspect ratio.');
  }
  if (referenceCrop !== undefined && (!artwork || typeof referenceCrop !== 'string' || referenceCrop.length > maxDraftPhotoLength ||
    !/^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(referenceCrop))) {
    throw new RequestError(400, 'Send a JPEG crop of the artwork.');
  }
  if (changeNotes !== undefined && (!artwork || typeof changeNotes !== 'string' || changeNotes.length > maxArtworkNotesLength)) {
    throw new RequestError(400, `Use up to ${maxArtworkNotesLength} characters of notes for the artwork.`);
  }
  if (response.destroyed) return;
  const usage = reserve();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  response.once('close', cancel);
  try {
    const model = artwork ? 'openai/gpt-image-2' : imageModel;
    const output = model.startsWith('bytedance-seed/')
      ? { resolution: '1K', output_format: 'jpeg' }
      : { quality: 'medium', output_format: 'webp', output_compression: 85 };
    const upstream = await fetch('https://openrouter.ai/api/v1/images', {
      method: 'POST', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(110000)]),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model,
        prompt: artwork
          ? `Generate just the described standalone artwork, using the attached crop if provided. Fill the frame and preserve the reference subject, style, edge treatment and composition where applicable. Include only lettering integral to a logo, product packaging or illustration. Omit page copy, buttons, borders and other sections.\nArtwork description: ${prompt}${changeNotes?.trim() ? `\nRequested changes for this image take priority over the description and crop: ${changeNotes.trim()}` : ''}`
          : `Create one standalone image for an editable layout. Keep the main subject inside the central crop area with breathing room. Avoid typography, logos, watermarks, frames or collage panels. ${prompt}`,
        ...(referenceCrop && { input_references: [{ type: 'image_url', image_url: { url: referenceCrop } }] }),
        aspect_ratio: aspect, ...output, n: 1, response_format: 'b64_json' }),
    });
    if (upstream.ok) {
      const result = (await upstream.json()).data?.[0];
      const bytes = result?.b64_json;
      const type = result?.media_type ?? `image/${output.output_format}`;
      if (['image/webp', 'image/jpeg', 'image/png'].includes(type) &&
        typeof bytes === 'string' && bytes.length <= 4_000_000 && /^[a-z0-9+/]+={0,2}$/i.test(bytes)) {
        return sendJson(response, 200, { src: `data:${type};base64,${bytes}`, usage });
      }
    } else {
      await upstream.body?.cancel();
    }
  } catch {
    if (response.destroyed) return;
  } finally {
    response.off('close', cancel);
  }
  sendJson(response, 502, { error: 'The image provider could not generate this artwork.', usage });
}

export async function handleChat(request, response, { apiKey, model, imageModel, reserve }) {
  if (!apiKey) throw new RequestError(503, 'AI generation is unavailable. Try local drafting.');
  const input = await readJson(request, 1_400_000 + maxDraftPhotos * (maxDraftPhotoLength + 500));
  if (['image', 'artwork'].includes(input?.mode)) return generateImage(response, input, { apiKey, imageModel, reserve });
  if (input?.mode === 'ideate') {
    return complete(response, { model, apiKey, reserve, messages: conversation(input), detailedDraft: true, ideate: true,
      planOnly: input.planOnly });
  }
  if (typeof input?.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 1200 ||
      !['create', 'edit', 'reconstruct', 'map'].includes(input.mode)) {
    throw new RequestError(400, 'Enter a design instruction.');
  }
  const { mode, prompt, selection, reference, context, format, exactCopy, uploads = [], slots, generatePhotos, pinnedText = [] } = input;
  if ((format !== undefined && (!['create', 'reconstruct'].includes(mode) || !Object.hasOwn(draftFormats, format))) ||
    (exactCopy !== undefined && (!['create', 'map'].includes(mode) || !Array.isArray(exactCopy) || exactCopy.length > maxCopyLines ||
      exactCopy.some((line) => typeof line !== 'string' || !line.trim() || line.length > maxCopyLength || /[\r\n]/.test(line))))) {
    throw new RequestError(400, `Choose a supported format and enter up to ${maxCopyLines} lines of exact copy.`);
  }
  const canvas = format && { format, width: draftFormats[format][0], height: draftFormats[format][1] };
  const image = typeof reference === 'string' && reference.length <= 1_360_000 &&
    /^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(reference) ? reference : null;
  if (!Array.isArray(uploads) || uploads.length > maxDraftPhotos || (input.uploads !== undefined && !['create', 'map'].includes(mode)) ||
    uploads.some((photo) => typeof photo?.label !== 'string' || !photo.label.trim() || photo.label.length > 100 ||
      typeof photo.src !== 'string' || photo.src.length > maxDraftPhotoLength ||
      !/^data:image\/(jpeg|webp|png);base64,[a-z0-9+/]+={0,2}$/i.test(photo.src))) {
    throw new RequestError(400, `Send up to ${maxDraftPhotos} labeled uploaded photos for a new design.`);
  }
  if (mode === 'map' && (!Array.isArray(slots) || !slots.length || slots.length > 60 ||
    slots.some((slot) => !Number.isInteger(slot?.slot) || slot.slot < 0 || slot.slot >= 60 || !['text', 'image'].includes(slot.type)) ||
    !Array.isArray(pinnedText) || pinnedText.length > maxCopyLines ||
    pinnedText.some((op) => !Number.isInteger(op?.slot) || !Number.isInteger(op.copyIndex) ||
      !slots.some((slot) => slot.slot === op.slot && slot.type === 'text') || exactCopy?.[op.copyIndex] === undefined) ||
    (generatePhotos !== undefined && typeof generatePhotos !== 'boolean'))) {
    throw new RequestError(400, 'Send the editable photo and text slots from the rebuilt layout.');
  }
  if (mode === 'reconstruct' && !image) throw new RequestError(400, 'Upload a layout reference to rebuild.');
  const details = JSON.stringify({ mode, prompt, selection, context, canvas, exactCopy,
    ...(mode === 'map' && { slots, pinnedText, generatePhotos }),
    ...(image && { reference: 'Layout reference follows this JSON.' }) });
  if (details.length > 36_000 || (reference != null && !image)) {
    throw new RequestError(400, 'Send a JPEG reference and a smaller selection.');
  }
  const payload = [{ type: 'text', text: details }];
  if (image) payload.push({ type: 'image_url', image_url: { url: image } });
  uploads.forEach(({ label, src }, index) => {
    payload.push({ type: 'text', text: JSON.stringify({ asset: draftPhotoKey(index), label }) },
      { type: 'image_url', image_url: { url: src } });
  });
  const detailedDraft = mode === 'reconstruct' || (mode === 'create' && (uploads.length > 0 || exactCopy?.length > 8));
  const system = mode === 'map' ? mapping : mode === 'reconstruct' ? `${instructions}\n${reconstruction}` : instructions;
  return complete(response, { model, apiKey, reserve, detailedDraft, retryInvalidJson: mode === 'reconstruct' || mode === 'map',
    messages: [{ role: 'system', content: system }, { role: 'user', content: payload }] });
}
