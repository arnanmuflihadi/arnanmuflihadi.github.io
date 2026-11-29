# The Cartographic Editorial

The first milestone covers the professional homepage and the Jakarta Transit Accessibility essay. Both are static GitHub Pages documents enhanced by JavaScript. The portfolio opens with research and keeps the playable Floating Urban Atlas a direct destination.

## Layout and type

- Homepage. A serif title and uneven two-column grid frame real Indonesian commercial-cluster data. The feature on Jakarta uses a larger measure, followed by offset West Java and business-center features. The six-study index sits alongside its heading and links to every permanent case-study URL. The portrait and original island artwork identify the author and the optional adventure.
- Case study. The research question and Scenario B map sit beside one another above the section links and executive summary. The narrative and sticky evidence pane form separate columns on wide screens. At phone widths the compact map stays above the text while the story is active. The figures and text follow the normal reading order if data or JavaScript is unavailable.
- Typography. The [specimen](type-specimens.html) compares three systems on the actual hero and research question. Newsreader with Source Sans 3 is the working selection. Newsreader puts an expressive italic next to readable roman headings, and Source Sans 3 gives labels and longer text a quieter rhythm. Instrument Serif with Public Sans is narrower and more theatrical at display size. Source Serif 4 with Inter sets a steadier, denser research tone. Local serif and sans-serif stacks cover failed font requests. Browser comparison of the exact fonts remains pending.
- Contrast. Primary and secondary text live on semantic paper and panel surfaces. Dark mode uses separate national cartography and monochrome island tones. Jakarta’s analytical classes use the same colors, breaks and geometry in both modes. A neutral boundary line keeps light classes distinguishable from the light panel. Map labels and score units are available as text.
- Motion. The homepage uses native scroll with immediate document access. The Jakarta map changes when the narrative reaches a chapter and offers a manual chapter selector. Reduced motion keeps chapter changes and the comparison slider available while disabling camera movement. Print-level navigation links remain ordinary anchors.

| Token | Printed Atlas | Nocturnal Atlas |
| --- | --- | --- |
| Paper | `#f3f0e9` | `#141616` |
| Surface | `#e8e5dd` | `#202323` |
| Text | `#20201e` | `#e7e5de` |
| Secondary text | `#595a55` | `#a9afac` |
| Editorial rule | `#bcb9b0` | `#484b4a` |
| Map surface | `#ece9e0` | `#232726` |
| Focus ring | `#7e421f` | `#e2a979` |

The theme bootstrap reads the stored selection and system preference before CSS. Theme selection carries between routes and tabs on the same origin. The light and dark variants retain the same work hierarchy. The World launcher is optional and keeps its full-color assets.

## Reference research

| Reference | Application |
| --- | --- |
| [Stamen](https://stamen.com/work/) | Make the purpose of each project explicit. Use subdued light and dark basemaps under the same analytical marks. |
| [Morphocode](https://morphocode.com/) | Use different visual variables for nominal island group and quantitative point count. |
| [The Pudding](https://pudding.cool/) | Introduce each study with a specific question or finding. Let the evidence determine the section. |
| [Fathom](https://www.fathom.info/projects/) | Vary the scale of featured research and keep the full index compact. |
| [Visual Cinnamon](https://www.visualcinnamon.com/) | Give each dataset a visual structure appropriate to its geography or ranking. |
| [Pentagram · MethaneSAT](https://www.pentagram.com/work/methanesat) | Place a dominant analytical figure near the study question and keep the surrounding story restrained. |
| [Pentagram · Goalkeepers](https://www.pentagram.com/work/goalkeepers) | Use repeating editorial rules and evidence captions to organize distinct formats. |
| [Locomotive](https://locomotive.ca/) | Pair selected work with a direct archive entry. Reserve movement for purposeful changes. |
| [Obys](https://obys.agency/) | Use a common underlying grid with deliberate variations in figure width. |
| [Studio Freight](https://studiofreight.com/) | Couple serif hierarchy and understated controls with authentic full-color imagery. |
| [Yashar Jamei](https://yasharjamei.github.io/) | Keep spatial analysis and the optional play experience discoverable on their own. |
| [Bruno Simon](https://bruno-simon.com/) | Keep movement guidance, quality settings and recovery controls inside the playable environment. |
| [Lusion](https://lusion.co/) | Give visitors separate entries for work and the cinematic experience. |

All thirteen references were retrieved. The review also inspected rendered MethaneSAT and Studio Freight pages in Chrome. Portfolio mockup text and image metadata guided the hierarchy, including the large national composition, the Jakarta narrative-and-map layout, and the lower Atlas feature. The original mockup pixels could not be transferred in this session. Every metric and map in the implementation comes from committed data or published artwork.

## Source material and assets

| Asset | Source and interpretation |
| --- | --- |
| Indonesia maps | `assets/data/cbd/indonesia_all_clusters.json` and provincial island group assignments from `assets/data/cbd/indonesia_cbd.json`. All 100 retained provincial DBSCAN clusters are shown. Circle area follows mapped commercial POI count. OpenStreetMap contributors supply POIs. Generalized [Natural Earth](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/) geography supplies coastlines. Coverage and marker overlap limit interpretation. |
| Primary-cluster rank | Four largest rank-one provincial clusters in the same records. The ranking concerns mapped POIs. |
| Jakarta map | Joined kelurahan geometry and the original `kelurahan_accessibility_60m.json`. The static Scenario B SVG preserves the six score breaks also used by the interactive case study. Thin neutral boundaries retain the visibility of pale classes. |
| West Java distribution | Existing research map derivatives from `assets/img/redesign/pangan-*.webp`. The study identifies priorities in modeled rice flows. |
| Portrait | Existing `assets/img/profile.jpg` supplied by the portfolio. |
| Atlas | Existing Transit Kingdom landscape poster, isolated and tonally adjusted into separate WebP illustrations. Geometry inside the playable world is served by the existing adventure URLs. |

## Implementation phases

| Phase | Milestone status |
| --- | --- |
| 0 · Baseline | Published snapshot, repository structure and live Chrome observations recorded in [QA](QA.md). |
| 1 · Art direction | Design system, typography specimens and authentic map and landscape artwork implemented. Rendered font comparison awaits preview. |
| 2 · Homepage | Professional homepage implemented with both themes and a dedicated route for the legacy living landscape. |
| 3 · Jakarta vertical slice | Essay implemented with eight original analytical views, static fallback and permanent chapter links. |
| 4–5 · Remaining pages | Continue after the first milestone receives approval. Apply the same reading system to Work, About, Contact and the five remaining cases. |
| 6 · Atlas integration | Keep launcher, landscape bookmarks and playable entry compatible. Evaluate future transitions with gameplay regression checks. |
| 7 · Release QA | Finish the full route, viewport, theme, accessibility and motion matrix before production approval. |

## Technical reuse

The case reuses the existing SVG map controller and the actual score datasets. Its geometry loads near the narrative section. Each map state binds to one chapter and has one native control. The split comparison uses the same projection and score scale for both cases. The original explorer and digital-twin pages remain reachable by link and load in the case document only when the reader opens their disclosures. Home and the Jakarta case need neither GSAP, Lenis, Three.js nor a map framework during initial reading. The playable world is available at `review/`. Old landscape query links resolve to `atlas-landscape.html`, which loads the existing landscape controllers and preserves the location state.
