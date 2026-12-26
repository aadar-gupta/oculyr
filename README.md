# Oculyr

Oculyr is a wearable performance platform that brings your words directly into your line of sight. Synchronize lyrics, scripts and speeches to your rhythm using beat-based, time-based or gesture-controlled playback.

Stay focused on your performance, not your prompts.

**In sight. In sync.**

## How the apps connect

![Studio manages the saved library in Supabase. Live reads it through the Connect function.](docs/diagrams/architecture.png)

[Mermaid source](docs/diagrams/architecture.mmd)

## Connecting glasses to an account

![Live displays a code. The signed-in user approves the glasses in Studio before Live receives read-only access.](docs/diagrams/pairing.png)

[Mermaid source](docs/diagrams/pairing.mmd)

## From draft to performance

<img src="docs/diagrams/performance.png" alt="Studio saves one versioned text. Live downloads the complete text and advances cues locally." width="480">

[Mermaid source](docs/diagrams/performance.mmd)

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

## Local development

With Docker running and dependencies installed, run `npm run dev:backend`. This starts the loopback-only Supabase project `oculyr-dev` and writes ignored development settings for both apps. It preserves manually configured files. Resolve any reported settings conflict before starting the apps.

Run `npm run dev:studio` and `npm run dev:live` in separate terminals. Use [Studio](http://localhost:5173) to register a local account and open its confirmation message in the [local inbox](http://127.0.0.1:55424). Open [Live](http://localhost:5174), select **Connect glasses**, and approve the displayed code in local Studio.

Use test data only. Production accounts and writing are separate. Automated database resets target `oculyr-local`, which uses different ports and volumes. Stop the development services with `npm run dev:backend:stop`.
