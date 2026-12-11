<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

BLANC picture rule (set by Yash, 12 Dec 2026, not to be changed)
1. Claude plans every post picture: the idea, the concept and the brief.
2. When a post needs a real-looking photo (people, the real product, a real-looking scene), GPT Image 2 makes the base photo from Claude's brief. For product posts it works from the owner's real product photos through the edit endpoint, so the product looks exactly right. GPT Image 2 adds no headline, text or logo; the product's real label stays as it is.
3. Claude then finishes the post in code: it checks the photo against the real product, then writes the design (layout, headline, text, logo, brand colours), and BLANC renders that code into the final picture.
4. When a post doesn't need a photo (text, offers, tips, quotes, graphic posts), Claude designs the whole post in code. No image model is called.
5. Nothing else writes the briefs or the designs, and no other image model makes pictures. If Claude or GPT Image 2 is down, the post waits and retries.
This covers still pictures, including every carousel slide. Reel video models stay as they are.
