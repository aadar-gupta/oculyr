# Website content and assets

Routes are defined in `apps/website/src/content.ts` and `legal.ts`. Global product names, app destinations and guides are in `config.ts`. The general landing-page and guide components live in `src/components`. Add future products to the shared registry only after a page and supported launch destination are ready. Every page needs a unique description and title. Include an explicit changelog date once the actual public revision and publication date are verified.

Use the independent `public/images` directory for optimized images and keep originals outside the production bundle. Use responsive WebP for photography and PNG for transparent marks and the QR. Include intrinsic dimensions, a concise alt description and a conceptual caption where applicable. Use the real UI with original practice content for screenshots. Crop or exclude status bars, account identities, actual codes, tokens and sensitive documents. The shipped Studio crop deliberately uses an older source capture and guide/product captions disclose this.

For application links, edit the shared app config. To regenerate an installation QR after any Live URL or name change, use Meta's official Web Apps publishing toolkit QR script with the resulting install deep link, without running the toolkit's deploy flow. Replace `install-qr.png`, scan it in an authorized device test and verify the presented app name, URL and installation outcome. This graphic contains public installation information only.

Update legal copy only after operator and legal approval, then set the actual effective date, update the contact route and remove the draft/noindex settings. See [legal review](../legal/REVIEW_REQUIRED.md).
