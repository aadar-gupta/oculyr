# Oculyr

Oculyr is a wearable performance platform that brings your words directly into your line of sight. Synchronize lyrics, scripts and speeches to your rhythm using beat-based, time-based or gesture-controlled playback.

Stay focused on your performance, not your prompts.

**In sight. In sync.**

## Organizing writing in Studio

- Browse nested folders and move items with the **Move** dialog.
- On desktop, drag a folder from its card background onto another folder or an ancestor/root breadcrumb. Use **Move** with keyboard or touch; native touch dragging is not required.
- Confirming a text move saves **that text**, including its pending writing and settings. Other drafts remain unsaved. Normal editing still requires **Save text**.
- Folder moves synchronize independently and never save writing. Failed operations show recovery feedback rather than retrying automatically.

## Technology stack

| Component | Technology |
| --- | --- |
| Language | TypeScript |
| Web dashboard | React + Vite + Tailwind CSS |
| Glasses application | Lightweight React + Meta Web APIs |
| Shared playback engine | TypeScript |
| Authentication | Supabase Auth |
| Database | Supabase PostgreSQL |
| Backend functions | Supabase Edge Functions |
| Hosting | Cloudflare Pages |
| DNS and domain | Cloudflare |
| Version control | GitHub |
| Unit testing | Vitest |
| Integration testing | Playwright |
