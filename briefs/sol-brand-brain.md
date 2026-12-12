# Brand brain

Open `/lab/brand-brain` and choose a business. Each view opens the same ten sections of the Brand Kit. The check states illustrate how the component behaves during a review.

| Option | What it shows | Trade-off |
| --- | --- | --- |
| Orbit | The brand’s mark sits on a thin plate. Ten numbered points represent the Brand Kit sections. | The orbit makes the kit easy to recognize. The accompanying section list makes the numbered points easy to find. |
| Imprint | The mark is formed from dots. The proportion of stronger dots rises with the number of checked sections. | It shows progress immediately. Fine details in dense wordmarks need the faint source image underneath. |
| Layers | The mark sits in front of ten individually selectable plates. | The layers make partial progress visible. The phone layout splits them into two columns so each has its own tap area. |

The lab uses the published storefront wordmarks. [Grey Soul](https://greysoul.coffee/) · [Subko](https://www.subko.coffee/)

## Screenshots

| Option | Grey Soul | Subko |
| --- | --- | --- |
| Orbit | [1440](sol-brand-brain/grey-soul-orbit-1440.png) · [390](sol-brand-brain/grey-soul-orbit-390.png) | [1440](sol-brand-brain/subko-orbit-1440.png) · [390](sol-brand-brain/subko-orbit-390.png) |
| Imprint | [1440](sol-brand-brain/grey-soul-imprint-1440.png) · [390](sol-brand-brain/grey-soul-imprint-390.png) | [1440](sol-brand-brain/subko-imprint-1440.png) · [390](sol-brand-brain/subko-imprint-390.png) |
| Layers | [1440](sol-brand-brain/grey-soul-stack-1440.png) · [390](sol-brand-brain/grey-soul-stack-390.png) | [1440](sol-brand-brain/subko-stack-1440.png) · [390](sol-brand-brain/subko-stack-390.png) |

![Orbit with Grey Soul’s logo at 1440 px](sol-brand-brain/grey-soul-orbit-1440.png)

![Imprint with Grey Soul’s logo at 390 px](sol-brand-brain/grey-soul-imprint-390.png)

![Layers with Subko’s logo at 390 px](sol-brand-brain/subko-stack-390.png)

## Critique

- The first Imprint lost the fine strokes in Grey Soul’s wordmark. The dots now fill more of each stroke, with a faint copy of the real logo behind them.
- Layers overlapped its controls on the phone. Two columns keep all ten buttons reachable.
- The section details sat below the entire list. They now appear first, and tapping a point on the phone brings the details into view.
- The desktop heading pushed the visualization down on small screens. A shorter explanation and responsive headline bring it above the fold.
- Chrome verified both viewport widths, logo switching, section selection, and the still logo with reduced motion. The same still appears on constrained connections or when a remote logo cannot be read by the canvas.

The creative-direction skill kept the business logo at the center and gave each option a distinct way to show progress. Design-principles put the currently selected section above the list. Web-design informed the phone layouts, focus treatment and reduced-motion behavior. Minimalist-review kept one shared set of section controls and CSS or Canvas rendering.
