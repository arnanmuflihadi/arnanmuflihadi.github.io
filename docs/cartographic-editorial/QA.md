# First milestone verification

Implementation and targeted regression checks are complete. The browser acceptance gate remains open.

## Baseline

The redesign branch `codex/cartographic-editorial` starts from the locally cached published GitHub Pages revision `f7935f3`, “Enable landing page island transitions on Pages.” The source has 1,536 tracked files, ten major professional routes plus the Bandung case study and legacy previews, six research cases in total, separate maps, a plain HTML/CSS/JavaScript site shell, GSAP, ScrollTrigger, Lenis, Three.js and the Atlas review bundle. The separate game-development checkout contained active changes and served only as a source of Git objects for the isolated checkout.

Chrome rendered the live homepage and Jakarta case page at 1440 × 900 and showed mobile views at 390 × 844. The baseline homepage put a large landscape/rendering surface ahead of the professional main landmark. The opening added game controls and a preparation status beside the research entry. Jakarta’s opening used a very tall sans-serif title block and a numbered outline below the introductory copy. An initial mobile viewport change showed an overlay during the navigation transition, making settled-state capture important. Desktop light and dark baseline captures were inspected. The dark Jakarta view put a faint line map behind the title, with analytical evidence deeper in the page. The browser activity contains baseline captures. The redesign captures remain pending.

The static audit detects pre-existing legacy template requirements, such as canonical footer links and an older static Pangan fallback contract, at the published revision. The new homepage and Jakarta route use current editorial shell and fallback checks. The legacy audit continues to report inherited issues on other routes.

## Independent critique and revisions

| Finding | Revision | Verification |
| --- | --- | --- |
| The mobile map and narrative originally used separate grid rows. A sticky visual in a short first row had little travel while the narrative scrolled. | At phone widths the map and narrative use ordinary block flow in the same container. Static and failed-data modes compact the narrative and remove the sticky stage. | CSS and state reviewed. Mobile live rendering remains pending. |
| The light Jakarta map’s palest class was close to the paper surface and white boundaries lost definition. | Neutral medium-tone borders define every kelurahan while keeping the score colors and breaks. The interactive map follows the same approach. | Original class values and static and live geometry checks passed. |
| National map typography shrinks considerably at phone width. | A native Map key discloses readable island names and circle-area reference sizes. | HTML and data inspected. Phone viewport review remains pending. |
| Repeating the same national map in the research features gave no additional evidence. | The business-centers feature now ranks the four largest primary provincial clusters with their committed POI counts. | Compared with the underlying cluster rows. |

An independent reviewer visually inspected both national SVGs, the Jakarta SVG on both theme backgrounds, and both Atlas artwork variants. They assessed the implemented source and assets. A score against the proposed 90/100 rubric requires rendered compositions in both themes, so no score was assigned. The main rubric covers originality, composition, typography, cartography, both themes, usability, motion and storytelling.

## Results

| Check | Result |
| --- | --- |
| Targeted homepage and case regression suite | 5 passed. Checks the permanent research URLs, key asset references, static landmarks, pre-paint theme initialization, preserved legacy bookmarks, equivalent national map encodings and Jakarta scenario behavior. |
| Jakarta controller | 8 chapter controls, 261 source polygons per map layer, keyboard-compatible comparison input, accurate split geometry at 75%, 60-minute scenario legend and data failure fallback. The integration test exercises a DOM fixture and underlying study records. |
| Merchant Citadel RPG unit suite | 38 passed with the published fixture directory wired into a temporary runner. The packaged test files expect `review/merchant/data`, while the actual published quest data is under `merchant-quest-assets/data`. Direct invocation therefore inherits an ENOENT from the published baseline. |
| Legacy static audit | Current editorial routes pass their checks. Existing issues remain on other routes and are tracked separately. |
| CSS/JS source and checkout | JavaScript, CSS, SVG and HTML structure checks passed, as did `git diff --check`. The two themes’ primary and secondary text on their paper and map surfaces range from 5.73:1 to 14.41:1 using the specified color values. Some older published CSS and browser code remain shared with the other case studies. |
| Actual redesign browser matrix and after screenshots | Pending. Python and Node listeners at `127.0.0.1:4317` were refused under the session permissions. Chrome reported connection refused. |
| RPG visual playthrough | Pending. The published adventure content and assets were retained. The new entry and compatibility logic passed source tests. |

## Preview and next browser run

From the checkout, start `python3 -m http.server 4317 --bind 127.0.0.1`. The local routes are:

- [Homepage](http://127.0.0.1:4317/)
- [Jakarta Transit Accessibility](http://127.0.0.1:4317/project-transit.html)
- [Typography comparison](http://127.0.0.1:4317/docs/cartographic-editorial/type-specimens.html)
- [Playable Atlas](http://127.0.0.1:4317/review/)
- [Legacy landscape](http://127.0.0.1:4317/atlas-landscape.html)

Capture both routes in light and dark at 390 × 844, 768 × 1024, 1024 × 768, 1440 × 900 and 1920 × 1080. Include full-page views and isolated captures of the header, project features, index, map chapters, slider, mobile map key and Atlas entry. Test keyboard and touch, no-JavaScript or denied-data fallback, theme persistence during route changes, reduced motion, console health and learning the world controls. Confirm first-frame visible type, mobile sticky progress, the score keys and semantic contrast. Review the asset and CSS decisions again at actual rendered scale before approval.

Run both targeted test files from the checkout with `node --test tests/*.test.mjs`.
