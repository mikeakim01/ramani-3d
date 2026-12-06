# Changelog

All notable changes to Ramani 3D. Newest first. Dates are when the change was committed.
Known problems that are not yet fixed live in `docs/OUTSTANDING_ISSUES.md`.

## Interiors to match the reference photos; fold-away controls (7 December 2026)

### Added
- **Fold the 3D controls away**: a handle on top of the controls on phones (tap, or swipe down or up) and a chevron button on wide screens. Folded, only Orbit / Walk in stays. It is remembered next time.
- **White luxe** finish, from the fourth photo:
  - polished white marble floors and white stone stair treads;
  - cove lighting and downlights;
  - a long cream sofa with brown cushions, a black low table and two brown poufs on a round rug;
  - tall plants.
- The **townhouse** demo now shows White luxe, with glass stair balustrades.

### Changed
- **Dark luxe** now follows the black kitchen photo:
  - wall units up to the ceiling, and a tall column with two steel ovens;
  - a black marble worktop and splashback, with a line of light under the wall units;
  - a grey marble block island with a thick slab top, and a walnut table running on from it;
  - grey velvet chairs with plum backs, a black bar of five spotlights hung over the island, and a greyer dark oak floor.
- **Warm modern** now follows the double-height living photo:
  - an L-shaped cream sectional with brown and black cushions, a dark timber coffee table and two cream armchairs on dark frames;
  - a long fire in the wall opposite the sofa;
  - clear glass globe pendants and black bar stools;
  - light oak in the kitchen too, and downlights.
- **Bright gallery** now follows the white herringbone photo:
  - two cream armchairs with orange cushions at a black coffee table;
  - clear glass pendants;
  - a dark island with a white stone top;
  - downlights.
- Modern kitchens keep their units against a wall rather than standing in open space. Plants and island sets go in whole or not at all.
- The Classic look is unchanged.

## House colours and finishing materials (6 December 2026)

### Added
- **Colours** button in the 3D view (an icon in the phone tab bar) opens a Colours & materials panel beside the model (a sheet on phones). Every choice shows at once, can be undone, and moves the estimate at the foot of the panel.
  - **Seven ready-made palettes**: Coastal white, Savanna sand, Charcoal and timber, Zanzibar coral, Kilimanjaro stone, Red earth brick, Modern concrete.
  - **Outside walls**: smooth paint, textured render, stone cladding, timber cladding, face brick, fair-faced concrete or coral stone, in a range of house paints or any colour.
  - **Feature finish**: a second material on the ground floor or the floors above (a stone base, a timber-clad upper floor).
  - **Roof**: corrugated sheets (mabati), standing seam, clay tiles, concrete tiles or stone-coated tiles, each in its colours.
  - **Windows, doors and inside walls**: frame colour, front door colour, and inside wall colour.
  - **Floors**: ceramic, large porcelain, terrazzo, marble, oak, walnut, herringbone, vinyl, polished concrete, carpet or decking, by kind of room in the panel, and room by room on the Rooms step.
- **The bill follows the materials**: the facade (split between the main and feature finish), the roof covering and each floor material get their own lines and prices (19 new prices, estimates to check with suppliers). Modern interior finishes now bill their timber, herringbone, marble and porcelain floors. A void's area comes off the slab and the floor.
- Tests: `palette.test.ts` (4) and 11 more checks in `tests/e2e/demos.py` (55).

### Notes
- Projects without colours chosen look and cost exactly as before. "Back to the finish’s look" removes the palette.

## Demo buildings, interior finishes and the cutaway (6 December 2026)

### Added
- **Five demo buildings** on the start screen, each opening straight into 3D, furnished and finished:
  - a two-storey villa;
  - a four-storey apartment block (two flats a floor round a shared U stair);
  - a mansion with a double-height great room under a glass-railed gallery;
  - a three-storey townhouse;
  - a bungalow with a stair up to a roof lounge and decked terrace.

  They are drawn in code from rooms and doors (`demos.ts`): the walls, partitions, windows and names follow from the rooms. They can be edited like any plan and saved as a project file.
- **Cutaway** in the 3D view: the roof lifts off and fades, then the walls drop to waist height, cut in red, so every room shows; tick again to close the building up. It plays by itself when a demo opens, and closes when you walk in. Ceiling lights hide while it is open.
- **Interior finishes**: Classic (the original look), Dark luxe, Bright gallery and Warm modern, for the whole house from the 3D view, and room by room on the Rooms step.
  - **Dark luxe**: matt black kitchen, grey marble island, dark oak, black track spots.
  - **Bright gallery**: white walls, herringbone floor, black frames, a ring light, globe pendants.
  - **Warm modern**: cream, light oak, stone and timber kitchen, warm cove lighting, brass pendants.

  Modern finishes give the kitchen a stone island with stools and pendants, and pendants over dining tables. Terraces, balconies and roofs get timber decking.
- **Double-height voids**: a Void tool on the Rooms step (O) cuts an opening in an upper floor. The slab gets the hole, a railing (black steel bars or glass) runs along every side not against a wall, and nothing is furnished over it.
- **Stairs**: a railing (black steel bars or glass) along their open sides and round the hole above, and open timber treads instead of solid concrete.
- **Wall heights per wall**: low parapets round a roof terrace.
- **Environment Studio**: marble island with stools, three pendant lights, ring light, track spotlights and a fireplace wall.
- Tests: `demos.test.ts` (6) and `tests/e2e/demos.py` (44).

### Changed
- Tall buildings are framed by their height as well as their width.
- Open passages (no door leaf) keep only a walk-through clear of furniture, not a door swing.
- Projects without a drawing (the demos) can open the plan steps; Detect again shows only when there is a drawing.

## Build screen fix on iPhone (6 December 2026)

### Fixed
- **Build screen on iPhone**: the drawing slid over the big percentage and hid the caption under it. In Safari the one-column grid measured its row before the drawing had its width; on narrow screens the screen is now a plain column.
- **Status bar**: stays dark on the build screen and in the 3D view (both always dark), also when the phone is in light mode.

## Rosso Glass: the new look, for desktop, iPhone and Android (6 December 2026)

### Changed
- **New look** across the app (start, plan steps, 3D view, Environment Studio, dialogs, Cost and Site panels, loader, status page): racing red on graphite (dark) or paper (light), glass bars and panels, rounded cards, pill buttons in sentence case, Inter with italic Inter Tight for figures. Titillium Web is no longer loaded.
- **App bar**: a red cube mark and an Apple-style segmented step control.
- **3D view**: the controls sit in a floating glass dock with a small drive-mode dial on Orbit / Walk in; icons on Snapshot, Drawings, Cost, 3D file and Save. On phones the dock is a sheet along the bottom with the actions as an icon tab bar.
- **Plan toolbar**: tool names only; a tool's how-to shows while it is on, so the bar stays one row.
- **Dialogs**: rounded with a blurred backdrop; on phones they rise from the bottom as sheets with a grabber, and their buttons stay in view while they scroll.

### Added
- **Figures in the 3D view** (wide screens): floor area, floors, rooms and the cost estimate in millions of shillings.
- **iPhone and Android**: full-screen layout around the notch and home bar (safe areas), home-screen app settings (status bar, title, theme colour for light and dark), Apple touch icon, a maskable Android icon and a 192 px icon, 44 px touch targets, 16 px text fields so iOS does not zoom in, no double-tap zoom on controls.

## Real prices: quotes, price sheets, a price book and a likely range (4 December 2026)

### Added
- **Quotes tab** in the Cost panel:
  1. **Ask suppliers**: pick a kind of supplier (hardware, block yard, sand and aggregate, tiles and sanitary, aluminium windows, carpentry), tick the materials, and send a numbered request in Swahili and English with this project's quantities, on WhatsApp or copied for SMS or e-mail. The request is kept with the project.
  2. **Read a reply**: paste the supplier's answer ("1. 18,500", "2) Y12 26,000 kwa nondo", "Tsh 45,000/=") with their name and the date; each line is read by its number. A 12 m bar's price becomes a price per kilo.
  3. **A supplier's price sheet**: a CSV or Excel file (.xlsx); description, unit and price columns are found from the header (English or Swahili: bidhaa, kipimo, bei …) or guessed, and each row is matched to the price list by its words (saruji, tofali inchi 6, bati geji 28, kokoto, vigae, nondo, mlango wa chuma …).
  - Every price read is shown with the current price and the change before it is used (changes over 60% highlighted, to catch a wrong unit); any match can be corrected or left out.
- **Where each price came from**: quote, price sheet or typed in, with the supplier and date, shown in the price list and on the bill PDF; prices over three months old are marked.
- **Price book** in this browser: prices from quotes and price sheets go into it (newer replaces older); "Save these prices to my price book" and "Use my price book here"; a project without prices of its own starts from it.
- **How sure the total is**: a likely range (quotes ±5%, price sheets ±8%, typed-in ±10%, published figures ±15%, estimates ±30%, more for old prices) and the share of the work priced from quotes, typed-in prices, published figures and estimates, in the panel, the PDF and the CSV.
- Dependency: `read-excel-file` (MIT), loaded only when an Excel file is read.
- Tests: `quotes.test.ts` (7) and 14 more checks in `tests/e2e/cost.py` (29).

## Site, rule checks and the permit set (4 December 2026)

### Added
- **Site & rules** (button in the floor bar, and in Drawings): the plot — frontage and depth, which side the road is on, where the house sits on it, the planning class (high, medium, low or super-low density, or the plot's own conditions), the ground floor's height above the ground — and its details for the permit drawings: council (Dar es Salaam City Council (Ilala), Kinondoni, Ubungo, Temeke, Kigamboni or any other), plot, block, area, title number, owner, road and its width, neighbouring plots, coordinates, architect and AQRB number. Saved with the project and undoable.
- **Rule checks**, each naming the regulation it comes from:
  - Urban Planning (Planning Space Standards) Regulations 2018 (GN 93): front, side and rear setbacks for the planning class, plot coverage, plot ratio and storeys.
  - Urban Planning (Building) Regulations 2018 (GN 80): main buildings 1.5 m from side boundaries (reg. 73); living and sleeping rooms at least 3.0 m high and 9.0 m² (reg. 75); doors and windows to the open air of an eighth of the floor area (reg. 76); a quarter of each room's walls on the outside (reg. 72); bathrooms and WCs with a window (reg. 78); the ground floor 30 cm above the ground.
- **Flags on the plan** while the checks are shown: the plot boundary and building lines on the ground floor, a boundary the house is too close to in red with the distance, failing rooms hatched red with what is wrong; a badge on the floor bar with the number to fix. Clicking a failure goes to its floor.
- **Permit set** (Drawings → Permit set): a cover sheet (A-001) with the site data, the rule checks (OK / NOT MET / CHECK), the list of drawings and boxes for the owner's, architect's, engineer's signatures and the council's stamp; a location plan (A-002, a sketch of the plot, its neighbours and the road, not to scale); the site plan at 1:200 (A-003: plot boundary with its sizes, the house filled, the roof edge and building lines dashed, the setbacks dimensioned, the road, neighbouring plot numbers, plot area); then floor plans at 1:100, the roof plan, elevations and sections at 1:50 where they fit, as GN 80's Fourth Schedule asks. Title blocks carry the council and plot.
- Tests: `rules.test.ts` (6) and `tests/e2e/rules.py` (18).

## Cost estimate: bill of quantities in TZS (4 December 2026)

### Added
- **Cost** button in the 3D view: a bill of quantities measured from every floor of the model and priced for Dar es Salaam in shillings.
  - **Substructure**: trench excavation, strip footings, block foundation walling, hardcore, damp-proof membrane, ground slab and mesh (footing width and depth are settings).
  - **Concrete**: suspended slabs (less stair holes), slab and beam formwork, ring beams on all masonry walls, stairs, and reinforcement by the kilo.
  - **Walling** by build-up (8", 6", 5", 4" block, brick, stone, gypsum partitions), net of doors and windows; gables and parapets.
  - **Roofing**: trusses on plan, sheets on the true sloping area at the roof's pitch, ridge and hip capping, fascia and gutters; or a flat concrete roof with membrane.
  - **Doors and windows** counted by type and size, with burglar-proof grilles.
  - **Finishes**: internal plaster and external render from the walls' real faces, soffit plaster, gypsum ceilings under the roof, screed, floor tiles from the rooms, skirtings less door openings, bathroom and kitchen wall tiles, emulsion and weathercoat.
  - **Services** allowances: electrical and plumbing on the floor area, bathroom sets and kitchen sinks.
  - Preliminaries (5%), contingency (10%) and VAT at 18% (off by default), all changeable; total and cost per m² of floor.
- **Price list** of 43 materials, labour and items in TZS, each with where it comes from: published figures (cement at the Dar es Salaam depots, Aug 2026; block yards, roofing sheets and aluminium windows advertised in Dar es Salaam; tiles; Y12 bars; day rates) or marked as an estimate to check with a supplier. Item rates are built from the list by recipes, so a new cement price flows into walling, plaster and concrete. Any price, or any item's rate, can be changed; changes are saved with the project and undoable (Ctrl+Z now works in the 3D view).
- **Materials to order**: cement bags (and tonnes), blocks by size, sand and aggregate (and tipper loads), Y12 bars, roofing sheets, tile boxes, paint buckets; fundi and labourer days.
- **Downloads**: the bill as an A4 PDF (bill with page totals carried forward, collection, materials and the price list used) and as a CSV that opens in Excel.
- Tests: `boq.test.ts` (9: measured walls, faces, floors, roof slope, totals, prices flowing through, own rates, materials, exports) and `tests/e2e/cost.py` (15).

## Elevations, sections and roof plans (4 December 2026)

### Added
- **Elevations**: all four sides, drawn from the model with hidden lines removed: walls of every floor, slab edges between floors, windows (frames, panes, louvres, projecting sills) and doors seen face on, and the roof (hip, gable with its gable ends, mono-pitch or flat with parapet). Named by the compass from the sheet's north arrow. Each has finished floor levels, wall plate and ridge marked (±0.000, +2.950 …) and a floor-to-floor height chain.
- **Sections**: A–A across the house and B–B down it, placed to miss walls running along the cut and to go through a stair where there is one. Walls, slabs, steps and the roof are shown cut (solid), with sill and head lines at windows and doors, the ceiling under a sloping roof, room names, and everything beyond seen as in an elevation. The cut lines, letters and arrows are marked on the ground floor plan.
- **Roof plan**: the roof's edges, ridges and hips from above, the walls below dashed, a fall arrow on every slope with its pitch, the ridge level, the overall eaves size and the overhang dimensioned.
- **Roof pitch and eaves** in the 3D view (next to Roof): pitch 8°–40° (usual: 25°, 8° for a mono-pitch) and eaves 300–1200 mm. Saved with the project and undoable; the 3D roof and every drawing use them.
- **Drawings dialog**: choose floor plans, roof plan, elevations and sections. Sheets are numbered A-1xx (plans and roof), A-2xx (elevations) and A-3xx (sections), two views to a page when they fit at the plans' scale. The DXF has them too, beside the plans, on layers A-ROOF-OTLN, A-ELEV-OTLN, A-SECT-MCUT and A-SECT-BYND. Files are now named …-drawings.pdf / .dxf.

### Changed
- The roof is one shared shape (`roofGeometry`) for the 3D model and the drawings.

## Floors and stairs (4 December 2026)

### Added
- **More than one floor.** A floor bar above the editing panel (Walls, Doors & windows, Rooms steps) switches floors and adds one above the top floor, started from:
  - the outside walls of the floor below, with their windows (doors become windows),
  - all of its walls,
  - its own drawing (PDF or image), read like the ground floor and lined up with the floor below by matching corners,
  - nothing, to draw it.
- **Floor settings**: name, level, wall height, slab thickness, moving everything on a floor to line it up, and deleting a floor. All undoable.
- **Stair tool** (U): drag from the foot the way it climbs (quarter turns; Shift for 15°). Straight flights or U-turns with a half landing; risers at most 175 mm and goings of 275 mm, worked out from the storey height. The inspector gives risers, goings and length, and changes the type, width, turn side and direction. On the plan: treads, the walking line with its arrow and UP; the floor above shows it dashed with DN.
- **3D**: every floor at its level on a slab of its thickness, with a hole where a stair comes up; concrete steps; the roof on the top floor. A *Show* picker in the 3D view hides upper floors to look inside. Automatic furniture keeps off stairs and stair holes.
- **Walk mode** climbs the stairs step by step and carries on on the floor above (and back down).
- **Furnishing upper floors**: a *Floor* picker in the Environment Studio hides the floors above and places furniture and people on the chosen floor at its level.
- **Drawings**: stairs on the PDF sheets and in the DXF (layer A-FLOR-STRS) with their riser count; IFC stairs (IfcStair, straight or half-turn) built step by step, and slabs with voids for them; every floor's plan uses its own drawing.
- The project bar counts rooms, area, doors and windows over all floors.
- Tests: `levels.test.ts` (7), stair drawing and IFC tests in `drawing.test.ts`, and `tests/e2e/floors.py` (27: add floor, stair tool and inspector, undo, nudging, floor settings, the 3D floor picker, climbing the stair in walk mode, furnishing the first floor, drawings).

## IFC, dimensions and wall build-ups (4 December 2026)

### Added
- **IFC export for BIM** (the *IFC for BIM* button in Drawings): IFC4 with the site, building and a storey per floor at its level; walls as extruded solids carrying their build-up as a material layer set; openings cut into them and filled by doors (with their swing type) and windows (with sill and head); a floor slab under the outline; each named room as a space with its floor area. Opens in Revit, ArchiCAD, BlenderBIM, Solibri; checked with IfcOpenShell (no schema issues, all geometry builds).
- **Dimension tool** (K) in the Walls, Doors & windows and Rooms steps: click the two points, then where the line goes. Dimensions snap to walls, read in millimetres at any angle (never upside down), can be selected, moved out or in, deleted and undone, and go onto the PDF sheets and into the DXF.
- **Wall build-ups**: each wall can be 8" or 6" sandcrete block (external, rendered outside), 6" or 4" block (internal), a tiled wet-room wall, burnt brick, stone, or a gypsum partition. Choosing one sets the thickness; the layers are listed under it and feed the IFC (and the coming bill of quantities). Walls with none chosen use the nearest by thickness.

## Drawings: PDF sheets and DXF (4 December 2026)

### Added
- **Drawings** button in the 3D view: floor plans as **PDF drawing sheets** or a **DXF file for CAD**.
  - **Sheets**: A1, A2, A3 or A4 landscape, one floor per sheet, vector and true to scale. The scale is 1:50, 1:100, 1:200 or 1:500, picked to fit the paper or chosen; the dialog says what each floor will print at.
  - **On each sheet**: walls drawn solid with clean corners and junctions; door leaves and swings, double and sliding doors; window frames and glass; room names with their areas; dimension chains on all four sides (wall junctions and openings, then the overall size), in millimetres, with figures that step aside when a gap is too narrow.
  - **Sheet furniture**: border, north arrow (turn it to suit the site), scale bar, the plan's title and scale, and a title block with project, client, location, drawing, scale and paper, date, drawn and checked by, sheet number (A-101, A-102 …), revision and standard notes.
  - **DXF**: AutoCAD R12, which every CAD program opens, in millimetres at full size, with US National CAD Standard layers (A-WALL, A-DOOR, A-GLAZ, A-AREA-IDEN, A-ANNO-DIMS, A-ANNO-TTLB). Walls are closed polylines, swings are arcs, text is sized for the print scale. Floors sit side by side.
  - Title block details are saved with the project, so the next export is ready.
- Tests: `src/__tests__/drawing.test.ts` (8: outlines, gaps, dimensions, valid PDF with a correct cross-reference table, true scale, Helvetica widths, DXF) and `tests/e2e/drawings.py` (16: dialog, fit, PDF checked with poppler, DXF audited with ezdxf, remembered details).

## Interior furniture and storage racks (4 December 2026)

### Added
- **Interior furniture** in the Environment Studio, in a new *Interior* tab: 38 pieces built in code (MIT, nothing downloaded), each with finishes to choose from.
  - Living room: 3- and 2-seat sofas, corner sofa, armchair, coffee table, side table, TV unit with TV, bookcase, floor lamp, rug.
  - Dining: 6- and 4-seat dining sets, dining chair, bar stool.
  - Bedroom: king, double and single beds, bunk bed, bedside table with lamp, 2- and 3-door wardrobes, dresser with mirror, baby cot.
  - Kitchen: base units, sink unit, wall cabinets (hang at 1.45 m), cooker with oven, fridge-freezer, island with stools.
  - Bathroom: toilet, basin with vanity and mirror, shower enclosure, bathtub.
  - Office, laundry and garage: desk with monitor, office chair, washing machine, workbench with pegboard, car.
  - Finishes: seven fabrics and leathers, oak, walnut, teak, white/grey/sage/black lacquer, brushed steel, five rug colours, five car paints.
  - Lamps glow at dusk like the garden lights. Furniture is solid in walk mode, except rugs and wall cabinets.
- In any room where furniture has been placed, the 3D view's automatic furniture (the simple shapes it adds by room type) steps aside, so the two never overlap. Hiding the surroundings brings it back.
- **Storage racks** in the Environment Studio, in a new *Storage* tab: heavy-duty 5-tier shelf, slim 5-tier shelf, shelf unit with back panel, rack with top rail, and a double-sided shop shelf. They come from the `Storage_racks.fbx` model you supplied: converted to one 131 KB GLB, in metres, each rack squared up, centred, standing on the ground, with its open front facing forward.
- Racks can be placed in the garden or inside the house (they stand on the ground floor), moved, turned and resized like any object, and come in eight finishes: grey steel, galvanised, black, white, blue, green and orange enamel, and teak. They're placed square to the house, front towards it. In walk mode they're solid.
- Model-file assets in general (`src/env/files.ts`): a file loads on first use and is shared by every copy; until it arrives a faint box of the right size stands in. Thumbnails wait for the file. The 3D file (GLB) export and project files include them.
- Tests: `src/__tests__/interior.test.ts` (4: every piece builds in every finish at its listed size), `src/__tests__/racks.test.ts` (3), and `tests/e2e/furniture.py` (21 checks, interior and racks).

## Tool refinements (3 December 2026)

### Changed
- **Reading plans**
  - Lettering is painted out before the walls are read again, so a title block or a heading in heavy type no longer turns into a wall with "doors" between its letters. On the Mbweni villa ground floor this took 49 walls / 41 doors down to 30 / 22 (about 19 real) from the PDF, and 45 / 36 to 28 / 19 from a PNG of it.
  - Hairline strokes outside the building (arrows, a line into the title strip) and groups of strokes well away from the building (sheet borders, key plans) are dropped.
  - Any short name inside the building is a room, even one the word list doesn't know ("Covered Loggia", "Cinema Room"). Text outside the building ("Garden · Pool side", the project title) is never a room. Stair notes ("20 risers"), voids, "double height" and "open above" are never rooms.
  - The scale is read from metre dimensions ("33.00 × 22.00") as well as millimetres, and from written room areas ("33.0 m²"); the estimates are cross-checked and the best-supported one wins. The villa reads "from the 33.00 × 22.00 m overall dimensions, matches the 13 room areas".
  - Turned text in PDFs (a name written up a narrow passage) gets the right position.
  - The main entrance defaults to the door nearest a Foyer, Entry, Lobby or Hall label, else the widest outside door.
- **Wall tool**: while drawing a run, type a length and press Enter for an exact wall in the direction of the pointer; Enter with nothing typed ends the run. The tag shows length and angle.
- **Arrow keys** nudge the selected wall (5 cm, Shift 50 cm; walls joined to it stretch along), slide a door or window along its wall, or move a room name. One undo step per burst.
- **Doors and windows**: placing or dragging one shows the clear gap on each side; it snaps to the middle of its gap. The details panel has *Gap left/right* (or top/bottom) fields and *Centre in its gap*.
- **Tape measure** (M) in the Walls, Doors & windows and Rooms steps: click two points (or drag) to read a distance, with its run across and down when slanted. It never changes the scale.
- **Environment Studio**
  - *Snap* (Q): moves in 10 cm steps, turns in 15° steps, sizes in 5 % steps. On by default.
  - Roads, paths, walls, fences and hedges get drag handles: white points to reshape, yellow dots between them to add a bend, a red square to move the whole line; click a point and press Delete to remove it. *Turn it 90°* in the panel.
  - Planting zones get a red square to move them and a blue diamond to resize them.
  - Objects get ↺ / ↻ quarter-turn buttons next to Rotation.

### Added
- `tests/e2e/tools.py` (19 checks): typed wall lengths, angle readout, nudging, door gaps and centring, tape measure.
- 8 more Studio checks in `tests/e2e/environment.py` (handles, snapping); unit tests for dimension figures, areas, names inside the building, lettering walls, text masking and handles (63 in all).

## Phones and touch screens (2 December 2026)

### Changed
- **Edit steps on phones** work like an app: the plan fills the screen and the step panel is a bottom sheet with a handle. Drag it to small, half or full height; tap the handle to switch between half and full; touching the plan while the sheet is full brings the plan back; picking a wall, door or room opens the sheet to show its details. Back and Next are always on screen. At full height the plan's toolbars step aside.
- **Landscape phones** put the plan beside a narrow scrolling panel, with a slimmer header.
- **3D view on phones**: a one-line title under the Edit plan and Environment buttons, full-width Orbit / Walk in, a scrolling row of options with a fade at its edge, Roof and Walls side by side, and Snapshot / 3D file / Save as an even row. The walk pad sits clear of the controls; on touch screens the keyboard walking hint is hidden. Landscape phones get one scrolling row.
- **Environment Studio on phones**: Done, Undo and Redo stay pinned while the top bar scrolls; the library is a bottom sheet (tucked, peek, open) that tucks itself away while you place, paint or draw, so you can tap the ground; a selection's details open as a sheet in its place. Bigger buttons, swatches and move handles on touch screens, and "tap" wording instead of "click" and "drag". Landscape phones get narrow side panels.
- **Start and help on touch screens**: "Choose your floor plan" and "Open files or photos" instead of drag-and-drop wording; help explains pinch, two-finger pan, tap and the walk pad instead of keyboard shortcuts, and opens as a full-height scrolling sheet on phones.
- The header's step row fades at its edges on phones instead of slicing the neighbouring steps.

### Added
- `tests/e2e/phone.py`: 29 checks at 390×844, 360×740 and 844×390 (touch) plus a desktop guard — no sideways scrolling, Back/Next always reachable, the sheet's drag states, every 3D control on screen, the walk pad, tap-to-place in the studio, details sheet, landscape layouts.

## Environment Studio (2 December 2026)

The building can now be shown in a living neighbourhood. Everything here is stored apart from the building and never changes it; older project files open as before (they simply have no surroundings until you open the Environment Studio).

### Added
- **Environment Studio** (the red *Environment* button in the 3D view). Left: an asset library with categories, search, rendered thumbnails, click-to-place and drag-and-drop. Centre: the model with its surroundings; click to select, then move, rotate and resize with handles. Right: properties of the selection. Undo/redo, Delete, Ctrl+D (duplicate), M/R/S (move/rotate/resize).
- **3D people**: man, woman, older man, boy, girl; slim/average/broad builds; casual, smart, sport, dress and kitenge outfits; skin, clothing and hair colours. Rigged and skinned, with animations played by three.js' AnimationMixer: standing, idle, walking (paces back and forth), sitting, relaxing, talking, waving; adjustable speed. People stand on the ground (or the floor indoors) and stay 85–115 % of their natural height.
- **Landscaping**: palms, coconut palm, mango, acacia, flame tree, cypress, Japanese maple, orange tree, banana; shrubs, clipped balls, hedges, bougainvillea, flowers, flower beds, agave, bird of paradise, ornamental grass, bamboo, potted plants; benches, table set with umbrella, sun loungers, pergola, fountain, swimming pool, decorative stones, raised planter; bollard lights, lamp posts, tree uplights, stone lantern. Materials can be changed per object.
- **Grass and ground painting**: five grass types and seven ground surfaces (soil, gravel, sand, concrete, paving, stepping stones, murram), painted with a brush or used as the base. Grass is drawn as instanced tufts with a light wind sway.
- **Planting zones**: drag two corners; the zone is filled with a plant at a chosen spacing, drawn as instances.
- **Terrain**: flat, sloped (fall % and direction) or raised plot, plus raise/lower/smooth/flatten brushes and a 1 m grid. The ground under the building always stays level with its floor.
- **Roads, driveways, paths, boundary walls, fences and hedges**, drawn point to point.
- **Neighbouring houses**: up to three (left, right, behind), in modern, villa, traditional and bungalow styles, with roof style, colours, distance, slide, rotation and size. They are placed outside the main plot, never on the building; overlaps are flagged.
- **Presets**: Tropical (the default), Mediterranean, Japanese, Suburban, Contemporary luxury and Minimalist, each a complete editable layout fitted to the building and the side the entrance faces. Reset, and save your own layout as a preset.
- **Lighting**: morning, midday, afternoon, sunset and night, with a sky, sun and shadows; lamps glow at dusk and the nearest ones light the ground at night.
- **Quality**: Low / Medium / High, plus switches for dense grass, animated people and the sky. People out of view, or more than 80 m away, are not animated.
- **Surroundings on/off** in the 3D view, to compare the building with and without them.
- Walk-through follows the terrain and can't pass through neighbours, boundary walls, fences, hedges or tree trunks.
- The **3D file (GLB)** includes the surroundings when they are showing (people in their current pose; terrain in its base colour).
- Tests: 12 unit tests for the environment model (54 in all) and a 39-check browser suite, `tests/e2e/environment.py`.

### Changed
- React (19) is used for the Environment Studio panels, loaded only when the studio opens (about 80 KB gzipped). This is the first piece of the React shell planned for Phase 1.
- The main app bundle grew from about 52 KB to 85 KB gzipped (the surroundings' 3D code).

## Phase 0: Stabilise (1 December 2026)

Foundations for the 3D editor. Nothing a person relies on was removed; saved projects and autosaves from before keep opening.

### Added
- **Autosave survives large drawings.** Autosave now uses the browser's IndexedDB instead of localStorage, so plans with drawings over about 4.5 MB are saved too. It saves on every edit. (P0.4)
- **A notice when autosave can't save** (private browsing, storage off, disk full). It stays on screen until a save works, and offers "Save a copy". Previously large saves were skipped silently. (P0.4)
- **Recovery when the browser resets 3D graphics.** The 3D view says it's paused, comes back by itself, and offers "Restart 3D view" if it doesn't. (P0.4)
- **Undo and redo say what they did**, for example "Undone: draw wall" or "Redone: set scale". (P0.3)
- Unit tests (Vitest, 42 tests), ESLint, and `npm run check` (type check, lint, tests). (P0.1–P0.4)
- The e2e regression now covers v2 files, v2 autosaves, scale in metres, IndexedDB, an 8 MB drawing, refused storage and context loss (33 checks). (P0.2–P0.4)

### Changed
- **Projects are stored in metres** (file format v3). The drawing becomes an underlay with a metres-per-pixel scale; walls, openings and labels are in metres. The format has room for several levels and stored objects. Setting the scale keeps the walls on the drawing. (P0.2)
- Saved files are `{ app: "ramani3d", v: 3, project }`. **v2 files still open** and are converted on the way in. (P0.2)
- Undo history keeps only what each edit changed (about 200 bytes for a wall) instead of a full copy, and holds 200 steps instead of 100. (P0.3)
- The project lives in one store (Zustand); the app reads and writes it only through that store. (P0.3)
- Shared plan geometry (lengths, projection, pieces between openings, bounds, which room a point is in) lives in one module, `geometry.ts`. (P0.4)
- Closing the 3D view now frees its canvas, listeners and observers. (P0.4)

### Migration
- Old localStorage autosaves (`ramani3d.v3`, and `ramani3d.v2` from before the metre model) are moved into IndexedDB the first time the app opens, then removed.

### Docs
- Product audit, technical architecture, feature inventory, implementation roadmap and regression test plan in `docs/`, updated for the end of Phase 0; this changelog; `docs/OUTSTANDING_ISSUES.md`.

## Before Phase 0 (1 December 2026)

- **OCR on-device:** English language data ships as base64 text through a worker wrapper, works under the site's CSP and in the claude.ai artifact; 90 s limit. (`92dd6eb`)
- **Advanced wall, door and window tools:** wall thickness presets, door types (single, double, sliding, opening) and window types (casement, sliding, fixed, louvre) with sill and head heights, flip hinge and swing, drag-resize, move a wall with joined ends following, split by double-click. (`1c06640`)
- **Drawing tools:** snapping with guides, wall runs, the Room tool, ghost previews. (`99ebdd4`)
- **Labels read on the device** to name rooms; roof styles (none, flat, gable, hip, shed); basic furniture laid out per room; Claude reading switched off for now. (`eb399df`)
- **Detection:** long windows bridged, door swings recognised per drawing, loose wall pieces dropped. (`b8d463a`)
