# 3D View UI

<!-- cspell:words Panini -->

The 3D View window's look and behavior. It matches the editor: the same
tokens, primitives, icons and Tolgee strings. The reference demo's overlay
([ref/venue-demo.html](ref/venue-demo.html)) is the approved layout. Rebuild it
with `packages/ui` components, not with the demo's CSS.

## UI-1 Opening the window

- In the editor, add "Open 3D View" to the toolbar section that holds view
  controls, with the Phosphor `Cube` icon, and to the app menu's View menu. If
  the window is already open, both focus it.
- The window title is "3D View — <show name>", in the app's `TitleBar`.
- When it opens, it shows the show's venue from the default camera
  (`pressBox`, or `geJudge` for the gym), arriving with the camera's fly-in.

## UI-2 Layout

Everything floats over a full-window canvas. The scene gets the space: only
the controls used while watching stay on screen, and choices made once per
show live in the settings panel (UI-7), and graphics choices per computer
in the app's Settings window (UI-9). Revised 2026-10-05,
replacing the first layout's venue and lighting bars and the wide camera bar.

- **Top left: camera.** One menu button (`VideoCamera` icon) names the
  current camera, or "Free view" after orbiting. It lists the kit's named
  cameras with their number keys; choosing the current one again flies back
  to it. "Pick a seat" (`Armchair` icon) sits beside it, in kits with stands.
- **Top right:** Fullscreen (`CornersOut` icon) and View settings (`GearSix`
  icon), which opens the settings panel under them.
- **Bottom left: playback, then the readout.**
  - The editor's Previous, Play and Next, and its playback speed button
    (UI-4).
  - The readout: set (page) name and count, from the selection and clock. A
    second line shows eye height and distance to the field center, in the
    field's measurement system (feet or meters).
- **Bottom right:** a notice, only when the view went to low quality on
  its own (UI-9).
- **Styling:**
  - Floating panels use the existing overlay pattern (`border-stroke`,
    `bg-modal`, `backdrop-blur-32`, `rounded-6`, `shadow-modal`).
  - Active segments use `accent`.
  - Text is `text-body` and labels are `text-sub`, uppercase and in mono.
  - Both themes work, following the app's theme setting.

## UI-3 Cameras

- **Selecting a camera** flies to it over 1.1 s, ease-in-out, with a small
  upward arc on long moves. With reduced motion, it jumps.
- **Moving freely:**
  - the viewer picks a control scheme in 3D View settings › Preferences,
    because a
    browser can't reliably tell a mouse wheel from a two-finger scroll
    (owner, 2026-11-09);
  - Orbit, the default (owner, 2026-11-10): drag to orbit; right-drag or
    Shift+drag to pan; scroll to zoom toward the cursor, eased over a few
    frames;
  - Map: drag to pan; Ctrl, Alt (Option), Shift or right-drag to orbit;
    scroll to zoom;
  - Trackpad: scroll or drag to orbit; Shift or right-drag to pan;
  - a pan keeps the point pressed under the pointer: the nearest of a
    performer, the seats in the stands or the ground, held only while the
    pointer's ray meets it at 15° or steeper and within 250 m (else it pans
    at a steady speed);
  - in all three, a flung orbit coasts to a stop, Ctrl or Alt + drag orbits, Shift
    or Option plus scroll pans, and a pinch zooms toward the cursor; touch
    and pen orbit with one finger, and two fingers pan and pinch;
  - zooming works as in CAD tools (owner, 2026-10-09): the camera and the
    orbit center scale about the point under the cursor (the nearest
    performer, else the ground, else a point at the orbit's distance), so
    that point stays put on screen and the view keeps its angle. It goes
    right up to the point, stopping 0.3 m short, and the orbit center comes
    along, so orbiting afterward turns about what you zoomed into. The near
    plane follows the distance in, down to 5 cm, so a close-up isn't
    clipped;
  - double-click to move the orbit center to the clicked spot.

  These work the same with either lens and at every camera, except at a
  camera whose type is Human eye, where drags look around from its spot
  (see the lens bullets below; 2026-12-02).

  The camera can't go below ground level. Moving manually deselects the camera
  chip.

- **Pick a seat:** shows a crosshair, then clicking a stand moves the camera
  to that seat at a seated eye height (1.2 m above the tread), looking at the
  field center. The mode ends after one pick, or with Esc.
- **Lens type: Human eye or Camera** (owner, 2026-11-17: "a person in this
  building, not a camera"; per camera since 2026-12-01, fork #1137, moved
  into Camera settings the same day, #1420): the Human eye lens shows what
  someone's eyes would see from the camera instead of what a phone photo
  from there shows. Each camera picks its type in its Camera settings, in
  the Lens section: "Type", "Human eye" or "Camera". Every camera may use
  either: seat, floor, top-down, blimp, high cameras, saved views and
  cameras that follow a performer. Untouched, the type is automatic: Camera
  for every camera (owner, 2026-12-02: "some people want it, just not by
  default"). The show stores a type
  only for a camera whose type the user picked (`lens` on its camera list
  entry, ADR 0010 D-5); picking the automatic one again clears it. Picking a
  type goes to that camera. Camera shows the photo-matched framing, which
  is how venues are checked against reference photos. "Pick a seat" isn't a
  saved camera and keeps the lens the view had. The Director always shows the
  plain camera. Changing the type of the camera in view turns the view into
  the new lens.
  - **Human eye button** (owner, 2026-12-02: "a toggle on the top left"):
    a toggle with glasses in the camera bar, after the camera menu, flips
    Human eye for the view at hand without changing any camera. Choosing a
    camera sets it to that camera's type; moving freely keeps it;
    following a performer with P turns it off. Greyed, with the reason as
    its tooltip, where the lens can't be drawn.
  - **Field of view shows the width seen.** With Camera, the Lens section
    is as before: focal length and the vertical field of view, one setting.
    With Human eye, it shows only "Field of view": how wide the eye sees,
    side to side, from 45° to 140°. It starts at the venue's width (105°,
    Mark Diesel 95°) and is stored per camera only once changed
    (`eyeWidthDeg`). No focal length is shown: a Panini picture has no
    rectilinear focal length to match. Below 45° the Panini lens is all
    but a plain camera and the picture is magnified past what an eye does
    (Camera's focal length is for that); past 140° the flat source the lens
    remaps needs about twice the pixels it does at 105° and grows without
    bound toward 180°, so the sides go soft.
  - **Looking around at a Human eye camera** (owner, 2026-12-02: "if a
    camera is set to human eye, change the controls to be like the
    head-moving thing"): choosing a camera whose type is Human eye holds
    the eye at its spot. A drag, or a trackpad scroll, turns the head; the
    wheel or a pinch narrows or widens the eye and saves that width to the
    camera; a double-click turns the head to face the spot. Turning the eye
    button off, or choosing another camera, leaves the spot, and drags
    orbit, pan and zoom from where the head looked. Human eye turned on
    with the button, or at a picked seat, only changes the picture. Out of
    a performer's eyes, scroll and pinch narrow or widen the eye instead of
    the follow camera's zoom.
  - A seat or floor camera that is moved or edited (Set to current view,
    or its position settings) becomes a saved view and keeps the type it
    showed: one the user picked, else the automatic one at that moment. The
    type and the eye width alone don't make a venue camera the show's own.
  - By default the picture is 105° wide (about what both eyes take in, against a
    phone's 60-70°) through a Panini lens (`d` 1, vertical compression
    0.25, as in Unreal's and Unity's): verticals stay straight, the middle
    keeps its scale and the sides compress gently, where a wide rectilinear
    camera would stretch them. A tall window narrows it so the middle
    never sees more than 85° top to bottom. A venue may set its own lens:
    Mark Diesel Stadium, a far bigger bowl, uses 95° and vertical
    compression 0.5, so the field, small and well below the eye, is larger
    and its sidelines stay straight.
  - Shadows are lifted a little, as an adapted eye sees them: the darkest
    parts by up to 45%, the lit field by under 5%, so roof steel and the
    upper decks read.
  - Going in or out blends over 0.9 s (a jump under reduced motion), along
    the fly-to.
  - Clicks pick what the picture shows: the window inverts the lens for
    every ray (pick-a-seat, zoom and pan targets, double-click).
  - It draws through the same post pipeline as a venue's bloom: the scene
    is drawn by the lens's wide source camera, bloom works on that, and
    the final pass reads both through the lens, so lamps bloom with the
    Human eye lens too. Lens ghosts stay where a camera puts them in the picture.
- **When the camera lands**, the crowd within 4.9 m of it is cleared, so a
  seat view isn't blocked by the nearest people. In a crossfade between two
  Director cameras each picture has its own view of the crowd
  (`Crowd.incoming`), so each camera keeps its own seats clear. A smooth move
  changes which seats are clear halfway.
- **Top-down** matches the 2D canvas orientation: front at the bottom, side 1
  on the left.
- **Keyboard:**
  - 1–9 select cameras in menu order;
  - F toggles fullscreen;
  - C toggles the crowd;
  - Esc cancels pick-a-seat, else closes the settings panel, else exits
    fullscreen.

## UI-4 Following the editor

- Performers move with the editor's playback. When paused, they hold the
  selected page's positions, like the 2D canvas.
- The editor owns playback. The window's playback buttons and keys ask the
  editor to run its own action (`view3d:playback-request`, ADR 0010 D-4), and
  the window follows the clock and selection the editor then sends. This lets
  a designer present from the 3D View, for example on a projector, without
  reaching for the editor.
- The buttons are the editor's own components
  (`components/timeline/TransportButtons.tsx`, `PlaybackSpeedButton.tsx`), so
  their icons, tooltips and modifier clicks match the editor's exactly:
  Shift+click and Alt+click on Previous and Next step a beat or go to the
  start or end, Shift+click on Play plays from the playhead (or pauses while
  playing), and the speed
  button steps on a click and opens its slider on a right-click. Their
  tooltips are in English, as the editor's are, rather than under `view3d.*`
  (UI-6).
- **Keys**, the editor's own: Space plays, or stops and goes back to where
  Play was pressed; Shift+Space plays from the playhead, or pauses where it
  is; Q and E go to the previous and next page, Shift+Q and Shift+E
  a beat, and Alt+Q and Alt+E (or Home and End) the start and end; ] and [
  held play at double and half speed. Space works even when a window button
  has focus, so a click never steals it; it doesn't apply in text fields or
  an open menu.
- Selected marchers show an accent ring.
- If the editor closes the show, the window closes.

## UI-5 Fullscreen (projector mode)

- Fullscreen hides the overlay after 3 seconds without pointer movement, and
  shows it again on movement. It doesn't hide while the settings panel is
  open. The readout stays visible, larger, in the bottom-left.

## UI-6 Strings

All strings go through Tolgee under `view3d.*`, for example
`view3d.camera.pressBox`, `view3d.kit.pro` and `view3d.lighting.roofClosed`.
Add the English values to `apps/desktop/i18n/en.json`.

## UI-7 Settings panel

The View settings button opens a panel at the top right, under the button.
It doesn't block the scene, so the viewer can orbit while trying a look; the
X, the button again or Esc close it. It has four sections:

- **This show**: the venue, saved in the show file and undoable in the
  editor (the hint says so):
  - the venue kits, two per row;
  - the kit's lighting presets;
  - in kits with stands: a Crowd switch and, while the crowd shows, the
    home and visitors colors it wears (`params.homeColor`, `awayColor`);
  - except in the gym: the end-zone lettering and its color
    (`params.endZoneText`, `endZoneColor`). The text saves on Enter or when
    focus leaves, and each color when its picker closes, so one edit is one
    undo step. Empty text means no lettering.
- **Graphics**: Quality and Resolution live in the app's Settings window
  (UI-9). Where there is no Settings window (the 3D View web preview), this
  section shows them here, with the same hints.
- **Preview only**: horn state, guard equipment and step-off foot, window
  state that is never saved, not even per computer (performer-behavior.md
  section 7.5). Each starts on Follow cues, which draws what the show's
  compiled cues say: Horn/Equipment cues from horns up, each guard
  section's own equipment, and the show's saved step-off foot with Feet
  cues setting their own. Picking a hold holds every carrier in it for the
  whole show; picking a guard piece puts it in every guard member's hands
  (cues still fit by section); picking a foot replaces the show's default
  foot. The section hint says the choices aren't saved and the cues decide.
- **Keyboard and mouse**: every key and pointer gesture the window knows.

## UI-8 Opening with the show

The editor's Settings > General has "Open 3D View when a show opens" (app
setting `view3dAutoOpen`, off by default). When it's on, the editor opens the
window each time it loads a show, including at app launch, without taking
focus from the editor.

## UI-9 Graphics in Settings

The app's Settings window has a **3D View** section for how the window draws
on this computer. Each choice is saved in local storage, which the 3D window
shares, so an open 3D View applies a change as it is saved:

- **Quality**: Automatic (default), Low, Medium or High. Automatic starts on
  the level it settled on here last time, or Medium, and steps down or up
  (fidelity.md §4), never while the show plays: a step waits until it has
  stopped for a second. The others are fixed. Picking one while the show
  plays pauses it where it is, then changes the quality; Shift+Space plays on
  from there. While a path is being recorded it ends the
  take, as Stop does. The fidelity
  brief's later Graphics work (Advanced rows) extends this row.
- **Resolution**: the most device pixels drawn per screen pixel: Sharp (2x,
  default), Balanced (1.5x) or Fast (1x). Low quality and battery saving
  draw at 1x whatever this says.
- **Pause drawing when nothing moves** and **Save power on battery**
  (`drawPolicy.ts`), both on by default.

The 3D window says when it went to Low on its own, in a card at the bottom
right that stays until the viewer answers it:

- when Automatic dropped to Low because the view was stuttering, each time,
  with Use High and Keep Low, which both fix the quality there;
- when WebGL draws in software (SwiftShader, llvmpipe, Microsoft Basic
  Render), once per computer. The view then always draws at Low, whatever
  Quality says, like the 2D field's low-quality mode, and the card says it
  will still be slow and how to get the GPU back. Only no WebGL at all
  replaces the scene with a message.

## Not in the MVP

The in-editor preview, saved custom views, split views, a camera track,
video export and venue import. Don't build these; they need a decision first.
