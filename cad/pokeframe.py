"""PokeFrame – Landscape Gallery E-Ink Frame for Onyx BOOX Poke 3 (build123d / text-to-cad).

Design:
- Minimalist two-tone gallery shadow-box picture frame inspired by a mitered wooden frame
  with a recessed white 45°-beveled passe-partout mat and equal borders on all 4 sides.
- 4 support-free FDM 3D-printable parts (each modeled Z-up in its exact print orientation):
    1. outer_frame  – wood-tone / beige PLA outer shadow-box frame (printed face-down)
    2. mat_insert   – matte white PLA passe-partout mat + integrated Poke 3 alignment cradle (printed face-down)
    3. back_cover   – flush rear cover with 4x M3 countersinks, dual-mode 90° USB-C exit slot,
                      dovetail easel receiver, and keyhole wall-mount slot (printed inside-face down)
    4. easel_stand  – removable slide-in rear easel leg tilting the frame 12° back (printed on foot)
- assembly combines all 4 parts in standing desktop pose with a reference BOOX Poke 3 model
  and a 90° right-angle USB-C plug/cable to verify alignment, fit, and cable clearance.

Check:
    cad run cad/pokeframe.py
    cad model dfm <id> --process printing --technology fdm --layer-height 0.2 --build-volume 220x220x250
"""

from __future__ import annotations

import math

import build123d as bd
from bd_materials import plastics
from bd_materials.processes import fdm
from cad import model

# ---------------------------------------------------------------------------
# 1. DEVICE PARAMETERS – Onyx BOOX Poke 3 (153 x 107 x 6.8 mm, 6" 1072x1448 300 ppi)
#    Oriented LANDSCAPE (rotated 90° CCW looking from front):
#      - USB-C chin edge on FRONT-RIGHT (-X in face-down print coordinates)
#      - Power button edge on FRONT-LEFT (+X in face-down print coordinates), 15 mm from top
# ---------------------------------------------------------------------------
DEV_L = model.param("dev_length", 153.0, min=145.0, max=165.0, unit="mm")
DEV_S = model.param("dev_width", 107.0, min=100.0, max=115.0, unit="mm")
DEV_T = model.param("dev_thickness", 6.8, min=5.5, max=9.0, unit="mm")
DEV_R = 4.0

PX_L, PX_S, PPI = 1448, 1072, 300
ACT_W = PX_L / PPI * 25.4  # 122.597 mm (horizontal active screen)
ACT_H = PX_S / PPI * 25.4  # 90.763 mm (vertical active screen)

BEZEL_PWR = model.param("bezel_top_orig", 9.0, min=5.0, max=15.0, unit="mm")
BEZEL_TB = (DEV_S - ACT_H) / 2.0  # 8.119 mm top & bottom (symmetric)
BEZEL_CHIN = DEV_L - ACT_W - BEZEL_PWR  # 21.403 mm USB-C chin side

USB_OFFSET_Y = model.param("usb_offset_y", 0.0, min=-20.0, max=20.0, unit="mm")
PWR_FROM_TOP = model.param("pwr_from_top", 15.0, min=5.0, max=40.0, unit="mm")
PWR_HOLE_D = 3.5

# ---------------------------------------------------------------------------
# 2. GALLERY FRAME & PASSE-PARTOUT PARAMETERS (EQUAL BORDERS ON ALL 4 SIDES)
# ---------------------------------------------------------------------------
FRAME_RAIL = model.param("frame_rail", 12.0, min=10.0, max=20.0, unit="mm")
MAT_VIS = model.param("mat_visible", 28.0, min=24.0, max=45.0, unit="mm")
MAT_T = model.param("mat_thickness", 2.5, min=2.0, max=4.0, unit="mm")
RECESS_DEPTH = model.param("recess_depth", 5.2, min=3.0, max=10.0, unit="mm")
OUTER_WALL = model.param("outer_wall", 4.5, min=3.5, max=7.0, unit="mm")
BACK_T = model.param("back_thickness", 2.5, min=2.0, max=4.0, unit="mm")

FIT_DEV = model.param("fit_device", 0.4, min=0.2, max=0.8, unit="mm")
FIT_PART = model.param("fit_part", 0.25, min=0.15, max=0.5, unit="mm")
FOAM = model.param("foam_pad", 1.0, min=0.0, max=2.5, unit="mm")
WIN_OVERLAP = model.param("win_overlap", 0.5, min=0.0, max=2.0, unit="mm")

OUTER_CHAMFER = 0.6
MITER_GROOVE = model.param("miter_groove", 0.35, min=0.0, max=0.8, unit="mm")

# M3 corner screws (M3x8 countersunk self-tapping; set pilot_d=4.0 for M3 heat-set inserts)
SCREW_PILOT_D = model.param("screw_pilot_d", 2.5, min=2.2, max=4.2, unit="mm")
SCREW_PILOT_DEPTH = 6.8
SCREW_CLEAR_D = 3.4
SCREW_HEAD_D = 6.2
SCREW_OFFSET_FROM_CAV = 5.0  # center of screw measured inward from cavity walls

# Rear easel stand & dovetail
TILT_DEG = model.param("tilt_deg", 12.0, min=8.0, max=20.0, unit="deg")
DOVE_H = 4.0          # height of dovetail rails protruding from back_cover
DOVE_W_BOT = 24.0     # wider base of dovetail slot (on back_cover face)
DOVE_W_TOP = 16.0     # narrower opening of dovetail slot (exact 45° flanks: 4 mm each side)
DOVE_RAIL_OUTER_W = 36.0
DOVE_Y_BOT = -66.0    # bottom open entry of dovetail receiver (frame print Y)
DOVE_Y_TOP = -12.0    # top engagement limit
DOVE_STOP_T = 5.0     # solid top stop wall (locks easel under gravity)
EASEL_FOOT_EXT = 56.0 # rearward desk foot projection past frame bottom-rear edge

# ---------------------------------------------------------------------------
# 3. DERIVED GEOMETRY (print coordinates: origin = window center, z=0 = front face)
# ---------------------------------------------------------------------------
WIN_W = ACT_W - 2.0 * WIN_OVERLAP
WIN_H = ACT_H - 2.0 * WIN_OVERLAP
WIN_FRONT_W = WIN_W + 2.0 * MAT_T
WIN_FRONT_H = WIN_H + 2.0 * MAT_T

# Equal border from inner window edge to outer frame edge on ALL 4 sides
BORDER_TOTAL = MAT_T + MAT_VIS + FRAME_RAIL
OUTER_W = WIN_W + 2.0 * BORDER_TOTAL
OUTER_H = WIN_H + 2.0 * BORDER_TOTAL

# Visible mat opening inside front wooden frame lip
FRONT_OPEN_W = OUTER_W - 2.0 * FRAME_RAIL
FRONT_OPEN_H = OUTER_H - 2.0 * FRAME_RAIL

# Internal rear cavity inside outer_frame
CAV_W = OUTER_W - 2.0 * OUTER_WALL
CAV_H = OUTER_H - 2.0 * OUTER_WALL

# Z stack-up (z=0 at front face of outer_frame, +z toward back)
POCKET_D = DEV_T + FOAM
Z_MAT0 = RECESS_DEPTH
Z_MAT1 = Z_MAT0 + MAT_T
Z_BACK0 = Z_MAT1 + POCKET_D
FRAME_DEPTH = Z_BACK0 + BACK_T

# Device bounds in face-down print coordinates (-X = USB-C chin, +X = power button edge)
DEV_X_MIN = -ACT_W / 2.0 - BEZEL_CHIN
DEV_X_MAX = ACT_W / 2.0 + BEZEL_PWR
DEV_CX = (DEV_X_MIN + DEV_X_MAX) / 2.0
DEV_Y_MIN = -DEV_S / 2.0
DEV_Y_MAX = DEV_S / 2.0

POCK_X_MIN = DEV_X_MIN - FIT_DEV
POCK_X_MAX = DEV_X_MAX + FIT_DEV
POCK_Y_MIN = DEV_Y_MIN - FIT_DEV
POCK_Y_MAX = DEV_Y_MAX + FIT_DEV

# Available clear cavity between Poke 3 chin edge and outer_frame inner wall (-X)
USB_CLEAR_X = (-CAV_W / 2.0) * -1.0 + POCK_X_MIN  # = CAV_W/2 - |POCK_X_MIN|

# Power button position in print coordinates (+X edge, near +Y top)
PWR_Y = DEV_Y_MAX - PWR_FROM_TOP
PWR_Z = Z_MAT1 + DEV_T / 2.0

# Corner boss geometry (hidden behind FRAME_RAIL at mat plane, 45° flare above mat)
BOSS_BASE = min(FRAME_RAIL - OUTER_WALL - 0.5, 7.0)  # 7.0 mm -> 11.5 mm < 12.0 mm rail
BOSS_FULL = 10.0
BOSS_FLARE_H = BOSS_FULL - BOSS_BASE  # 3.0 mm (exact 45° overhang)

# Colors (matching reference gallery frame: light birch wood + matte white passe-partout)
COLOR_WOOD = "#D8C39E"
COLOR_MAT = "#F5F4F0"
COLOR_BACK = "#E6E4DD"
COLOR_DEVICE = "#2A2D32"
COLOR_SCREEN = "#D4D3CC"
COLOR_CABLE = "#22252A"


def _pla_material(color: str):
    mat = plastics.pla(process=fdm(layer_height_mm=0.2))
    mat.pbr = mat.pbr.override(roughness=0.68)
    return mat, color


def _screw_centers() -> list[tuple[float, float]]:
    sx = CAV_W / 2.0 - SCREW_OFFSET_FROM_CAV
    sy = CAV_H / 2.0 - SCREW_OFFSET_FROM_CAV
    return [(-sx, -sy), (sx, -sy), (sx, sy), (-sx, sy)]


def _box_bounds(x0: float, y0: float, z0: float, x1: float, y1: float, z1: float):
    """Axis-aligned box spanning exact coordinate bounds [x0, x1] x [y0, y1] x [z0, z1]."""
    return bd.Pos((x0 + x1) / 2.0, (y0 + y1) / 2.0, (z0 + z1) / 2.0) * bd.Box(
        x1 - x0, y1 - y0, z1 - z0
    )


def _corner_boss_solid(sx_sign: int, sy_sign: int):
    """Single corner screw boss inside outer_frame with 45° self-supporting flare above mat."""
    cx = sx_sign * (CAV_W / 2.0)
    cy = sy_sign * (CAV_H / 2.0)

    def _rect_at_z(size: float, z: float):
        x0 = cx - size if sx_sign > 0 else cx
        x1 = cx if sx_sign > 0 else cx + size
        y0 = cy - size if sy_sign > 0 else cy
        y1 = cy if sy_sign > 0 else cy + size
        return bd.Plane.XY.offset(z) * bd.Pos((x0 + x1) / 2.0, (y0 + y1) / 2.0) * bd.Rectangle(
            x1 - x0, y1 - y0
        )

    # Overlap 0.2 mm into outer_frame rabbet ledge for clean union
    lower = bd.extrude(_rect_at_z(BOSS_BASE, Z_MAT0 - 0.2), MAT_T + 0.2)
    flare = bd.loft(
        [_rect_at_z(BOSS_BASE, Z_MAT1), _rect_at_z(BOSS_FULL, Z_MAT1 + BOSS_FLARE_H)],
        ruled=True,
    )
    upper = bd.extrude(
        _rect_at_z(BOSS_FULL, Z_MAT1 + BOSS_FLARE_H),
        Z_BACK0 - (Z_MAT1 + BOSS_FLARE_H),
    )
    return lower + flare + upper


def _miter_groove_cutter(sx_sign: int, sy_sign: int):
    """Subtle 45° V-groove along front corner miter line on z=0."""
    if MITER_GROOVE <= 0.0:
        return None
    x_out = sx_sign * (OUTER_W / 2.0)
    y_out = sy_sign * (OUTER_H / 2.0)
    x_in = sx_sign * (FRONT_OPEN_W / 2.0)
    y_in = sy_sign * (FRONT_OPEN_H / 2.0)

    # Extend slightly past endpoints so the V-groove cuts cleanly through both edges
    dx = x_in - x_out
    dy = y_in - y_out
    length = math.hypot(dx, dy)
    ux, uy = dx / length, dy / length
    nx, ny = -uy, ux

    # Triangular prism along the diagonal
    half_w = MITER_GROOVE  # 45° V-groove: half-width == depth
    p_start = (x_out - ux * 1.5, y_out - uy * 1.5, 0.0)
    plane = bd.Plane(
        origin=p_start,
        x_dir=(nx, ny, 0.0),
        z_dir=(ux, uy, 0.0),
    )
    tri = plane * bd.Polygon(
        (-half_w, -0.05),
        (half_w, -0.05),
        (0.0, MITER_GROOVE),
        align=None,
    )
    return bd.extrude(tri, length + 3.0)


@model
def outer_frame():
    """Outer gallery shadow-box frame, modeled Z-up face-down for support-free FDM printing."""
    assert USB_CLEAR_X >= 14.0, (
        f"USB-C right-angle plug clearance ({USB_CLEAR_X:.2f} mm) < 14 mm – increase MAT_VIS or FRAME_RAIL"
    )
    assert FRAME_RAIL - OUTER_WALL >= BOSS_BASE + 0.4, (
        "Corner boss would be visible past FRAME_RAIL – increase FRAME_RAIL or reduce OUTER_WALL"
    )

    body = _box_bounds(
        -OUTER_W / 2.0, -OUTER_H / 2.0, 0.0,
        OUTER_W / 2.0, OUTER_H / 2.0, FRAME_DEPTH,
    )

    # Crisp subtle chamfer on the 4 front perimeter edges (z=0) and 4 vertical outer corners
    front_outer_edges = [
        e for e in body.edges()
        if abs(e.center().Z) < 1e-4
    ]
    body = body.chamfer(OUTER_CHAMFER, None, front_outer_edges)

    # Front shadow-box recess opening (through entire depth)
    front_cut = _box_bounds(
        -FRONT_OPEN_W / 2.0, -FRONT_OPEN_H / 2.0, -1.0,
        FRONT_OPEN_W / 2.0, FRONT_OPEN_H / 2.0, FRAME_DEPTH + 1.0,
    )
    # Rear rabbet cavity (z = Z_MAT0 .. FRAME_DEPTH) – steps INWARD as z increases -> ZERO overhangs!
    cav_cut = _box_bounds(
        -CAV_W / 2.0, -CAV_H / 2.0, Z_MAT0,
        CAV_W / 2.0, CAV_H / 2.0, FRAME_DEPTH + 1.0,
    )
    frame = body - [front_cut, cav_cut]

    # Add 4 self-supporting corner screw bosses inside the cavity
    for sx_s in (-1, 1):
        for sy_s in (-1, 1):
            frame = frame + _corner_boss_solid(sx_s, sy_s)

    # Cut 4 M3 screw pilot holes from Z_BACK0 downward
    cuts = []
    for sx, sy in _screw_centers():
        cuts.append(
            bd.Pos(sx, sy, Z_BACK0 - SCREW_PILOT_DEPTH / 2.0 + 0.1)
            * bd.Cylinder(SCREW_PILOT_D / 2.0, SCREW_PILOT_DEPTH + 0.2)
        )

    # Cut horizontal power button pinhole through +X outer wall (3.5 mm round -> support-free FDM)
    cuts.append(
        bd.Pos(OUTER_W / 2.0 - OUTER_WALL / 2.0, PWR_Y, PWR_Z)
        * bd.Rot(0, 90, 0)
        * bd.Cylinder(PWR_HOLE_D / 2.0, OUTER_WALL + 4.0)
    )

    # Subtle 45° miter V-grooves on front face (z=0)
    if MITER_GROOVE > 0.0:
        for sx_s in (-1, 1):
            for sy_s in (-1, 1):
                g = _miter_groove_cutter(sx_s, sy_s)
                if g is not None:
                    cuts.append(g)

    frame = frame - cuts
    frame = frame.clean()
    assert frame.is_valid, "outer_frame geometry is invalid"

    frame.label = "outer_frame"
    mat, col = _pla_material(COLOR_WOOD)
    frame.material = mat
    frame.color = col
    return frame


@model
def mat_insert():
    """Recessed white 45°-beveled passe-partout mat with integrated Poke 3 alignment cradle.

    Modeled Z-up face-down (z=0 = visible front white face, z=MAT_T = screen contact face,
    z=MAT_T..MAT_T+cradle_h = rear Poke 3 locating ribs). Zero supports on FDM!
    """
    mw = CAV_W - 2.0 * FIT_PART
    mh = CAV_H - 2.0 * FIT_PART
    cradle_h = POCKET_D - 0.5  # 7.3 mm: sits 0.5 mm below back_cover so foam presses Poke 3 flush
    rib_t = 3.0

    plate = _box_bounds(-mw / 2.0, -mh / 2.0, 0.0, mw / 2.0, mh / 2.0, MAT_T)

    # 45° beveled passe-partout window (wider at z=0 front face, exact WIN_W x WIN_H at z=MAT_T)
    z0, z1 = -0.05, MAT_T + 0.05
    extra0 = MAT_T - z0
    extra1 = MAT_T - z1
    win_cut = bd.loft(
        [
            bd.Plane.XY.offset(z0) * bd.Rectangle(WIN_W + 2.0 * extra0, WIN_H + 2.0 * extra0),
            bd.Plane.XY.offset(z1) * bd.Rectangle(WIN_W + 2.0 * extra1, WIN_H + 2.0 * extra1),
        ],
        ruled=True,
    )

    # Corner notches around outer_frame corner bosses (completely hidden behind FRAME_RAIL!)
    notch_sz = BOSS_BASE + FIT_PART  # 7.25 mm from cavity corner -> 11.75 mm < 12.0 mm rail
    cuts = [win_cut]
    for sx_s in (-1, 1):
        for sy_s in (-1, 1):
            cx = sx_s * (CAV_W / 2.0)
            cy = sy_s * (CAV_H / 2.0)
            x0 = cx - notch_sz if sx_s > 0 else cx - 1.0
            x1 = cx + 1.0 if sx_s > 0 else cx + notch_sz
            y0 = cy - notch_sz if sy_s > 0 else cy - 1.0
            y1 = cy + 1.0 if sy_s > 0 else cy + notch_sz
            cuts.append(_box_bounds(x0, y0, -0.5, x1, y1, MAT_T + 0.5))

    # 1.0 mm thickness relief on back of mat over USB-C plug zone (allows thick 90° plugs up to 8.8 mm!)
    usb_relief = _box_bounds(
        -mw / 2.0 + 1.0, USB_OFFSET_Y - 22.0, MAT_T - 1.0,
        DEV_X_MIN + 0.5, USB_OFFSET_Y + 22.0, MAT_T + 0.5,
    )
    cuts.append(usb_relief)

    mat_part = plate - cuts

    # Integrated Poke 3 alignment cradle ribs on back face (z = MAT_T .. MAT_T + cradle_h)
    z_rib0 = MAT_T - 0.1
    z_rib1 = MAT_T + cradle_h

    # Top and bottom long locating rails
    rail_top = _box_bounds(POCK_X_MIN - 2.5, POCK_Y_MAX, z_rib0, POCK_X_MAX + rib_t, POCK_Y_MAX + rib_t, z_rib1)
    rail_bot = _box_bounds(POCK_X_MIN - 2.5, POCK_Y_MIN - rib_t, z_rib0, POCK_X_MAX + rib_t, POCK_Y_MIN, z_rib1)

    # Power-button side (+X) full locating rail
    rail_pwr = _box_bounds(POCK_X_MAX, POCK_Y_MIN - rib_t, z_rib0, POCK_X_MAX + rib_t, POCK_Y_MAX + rib_t, z_rib1)

    # Power-button pin guide sleeve extending from +X rail nearly to outer_frame pinhole
    guide_x1 = mw / 2.0 - 2.0
    pwr_guide_block = _box_bounds(
        POCK_X_MAX + rib_t - 0.2, PWR_Y - 4.0, z_rib0,
        guide_x1, PWR_Y + 4.0, z_rib1,
    )

    # USB-C chin side (-X) two corner stops leaving a generous 64 mm open bay for 90° cable & downward bend
    chin_stop_top = _box_bounds(POCK_X_MIN - 2.5, 24.0, z_rib0, POCK_X_MIN, POCK_Y_MAX + rib_t, z_rib1)
    chin_stop_bot = _box_bounds(POCK_X_MIN - 2.5, POCK_Y_MIN - rib_t, z_rib0, POCK_X_MIN, -40.0, z_rib1)

    mat_part = mat_part + rail_top + rail_bot + rail_pwr + pwr_guide_block + chin_stop_top + chin_stop_bot

    # Drill 3.5 mm power-button guide bore straight through rail_pwr + guide sleeve
    pwr_z_local = MAT_T + DEV_T / 2.0
    pwr_bore = (
        bd.Pos((POCK_X_MAX + guide_x1) / 2.0, PWR_Y, pwr_z_local)
        * bd.Rot(0, 90, 0)
        * bd.Cylinder(PWR_HOLE_D / 2.0, (guide_x1 - POCK_X_MAX) + 4.0)
    )
    mat_part = (mat_part - pwr_bore).clean()
    assert mat_part.is_valid, "mat_insert geometry is invalid"

    mat_part.label = "mat_insert"
    mat, col = _pla_material(COLOR_MAT)
    mat_part.material = mat
    mat_part.color = col
    return mat_part


@model
def back_cover():
    """Flush rear cover with M3 countersinks, dual-mode 90° USB-C exit slot, dovetail receiver, and keyhole.

    Modeled Z-up inside-face down (z=0 = inside face touching foam, z=BACK_T = flush rear face,
    z=BACK_T..BACK_T+DOVE_H = 45° self-supporting dovetail receiver rails). Zero supports on FDM!
    """
    bw = CAV_W - 2.0 * FIT_PART
    bh = CAV_H - 2.0 * FIT_PART

    plate = _box_bounds(-bw / 2.0, -bh / 2.0, 0.0, bw / 2.0, bh / 2.0, BACK_T)

    # Dovetail receiver boss on outside rear face (z = BACK_T .. BACK_T + DOVE_H)
    # Two outer rails with 45° inward-sloping dovetail flanks + solid top stop wall (locks under gravity)
    rail_block = _box_bounds(
        -DOVE_RAIL_OUTER_W / 2.0, DOVE_Y_BOT, BACK_T - 0.1,
        DOVE_RAIL_OUTER_W / 2.0, DOVE_Y_TOP + DOVE_STOP_T, BACK_T + DOVE_H,
    )
    # Cut 45° dovetail channel strictly through rail_block (z >= BACK_T) so plate face stays flush
    dove_slot_prof = bd.Plane.XZ.offset(-DOVE_Y_BOT + 0.5) * bd.Polygon(
        (-DOVE_W_BOT / 2.0, BACK_T),
        (DOVE_W_BOT / 2.0, BACK_T),
        (DOVE_W_TOP / 2.0, BACK_T + DOVE_H + 0.1),
        (-DOVE_W_TOP / 2.0, BACK_T + DOVE_H + 0.1),
        align=None,
    )
    dove_slot = bd.extrude(dove_slot_prof, (DOVE_Y_TOP - DOVE_Y_BOT) + 0.5, dir=(0, 1, 0))
    rail_with_slot = rail_block - dove_slot

    cover = plate + rail_with_slot

    cuts = []
    # 4 countersunk M3 screw holes (countersink at z=BACK_T facing outward)
    csk_h = (SCREW_HEAD_D - SCREW_CLEAR_D) / 2.0
    for sx, sy in _screw_centers():
        cuts.append(
            bd.Pos(sx, sy, BACK_T / 2.0) * bd.Cylinder(SCREW_CLEAR_D / 2.0, BACK_T + 2.0)
        )
        # Cone: narrow at z = BACK_T - csk_h, wide at z = BACK_T
        cuts.append(
            bd.Pos(sx, sy, BACK_T - csk_h / 2.0 + 0.02)
            * bd.Cone(SCREW_CLEAR_D / 2.0, SCREW_HEAD_D / 2.0, csk_h + 0.04)
        )

    # Dual-mode 90° USB-C cable exit slot on -X side (supports BOTH back-bend & downward side-bend 90° cables!)
    # Aligned cleanly in the open channel outside chin_stop_bot (x < -85.6) while keeping >=2.1 mm edge margin
    slot_x = -CAV_W / 2.0 + 7.6  # ~ -91.2 mm
    slot_w = 11.0
    slot_y_top = USB_OFFSET_Y + 12.0
    slot_y_bot = -62.0
    slot_len = slot_y_top - slot_y_bot
    usb_slot = bd.extrude(
        bd.Plane.XY.offset(-0.5)
        * bd.Pos(slot_x, (slot_y_top + slot_y_bot) / 2.0)
        * bd.SlotOverall(slot_len, slot_w, rotation=90),
        BACK_T + 1.0,
    )
    cuts.append(usb_slot)

    # Bonus keyhole wall-mount slot centered near top (in empty cavity above Poke 3, y = +62..+72)
    kh_y_circle = 62.0
    kh_y_top = 72.0
    kh_circle = bd.Pos(0.0, kh_y_circle, BACK_T / 2.0) * bd.Cylinder(4.0, BACK_T + 2.0)
    kh_neck = bd.extrude(
        bd.Plane.XY.offset(-0.5)
        * bd.Pos(0.0, (kh_y_circle + kh_y_top) / 2.0)
        * bd.SlotOverall(kh_y_top - kh_y_circle + 4.4, 4.4, rotation=90),
        BACK_T + 1.0,
    )
    cuts.extend([kh_circle, kh_neck])

    cover = (cover - cuts).clean()
    assert cover.is_valid, "back_cover geometry is invalid"

    cover.label = "back_cover"
    mat, col = _pla_material(COLOR_BACK)
    cover.material = mat
    cover.color = col
    return cover


def _easel_profile_points():
    """Compute easel side profile in standing world (Y_back, Z_up) coordinates.

    Bottom-rear edge of outer_frame sits at (Y=0, Z=0).
    Frame back plane rises along unit vector u_h = (sin(tilt), cos(tilt)).
    Outward normal to frame back plane is u_n = (cos(tilt), -sin(tilt)).
    """
    th = math.radians(TILT_DEG)
    s, c = math.sin(th), math.cos(th)

    def back_pt(h: float, n: float) -> tuple[float, float]:
        return (h * s + n * c, h * c - n * s)

    # Height along frame back measured from bottom outer edge of outer_frame (y_frame = -OUTER_H/2)
    h_dove_bot = DOVE_Y_BOT + OUTER_H / 2.0
    h_dove_top = DOVE_Y_TOP + OUTER_H / 2.0

    # Front contact face of easel sits flush against back_cover's dovetail rail outer face (n = DOVE_H)
    # Wait: the male dovetail tongue fills n = 0 .. DOVE_H (0.2 mm gap at n=0 so it never binds on plate),
    # and the main strut body sits behind n = DOVE_H!
    n_strut_front = DOVE_H + 0.25

    # Where does the line n = n_strut_front intersect the desk (Z = 0)?
    # h * c - n * s = 0  =>  h0 = n * tan(th)
    h_desk_front = n_strut_front * math.tan(th)
    p_foot_front = back_pt(h_desk_front, n_strut_front)  # Z = 0 exactly
    p_top_front = back_pt(h_dove_top - 0.3, n_strut_front)
    p_top_rear = back_pt(h_dove_top - 0.3, n_strut_front + 10.0)
    p_foot_rear = (EASEL_FOOT_EXT, 0.0)

    return {
        "th": th,
        "back_pt": back_pt,
        "h_dove_bot": h_dove_bot,
        "h_dove_top": h_dove_top,
        "n_strut_front": n_strut_front,
        "p_foot_front": p_foot_front,
        "p_top_front": p_top_front,
        "p_top_rear": p_top_rear,
        "p_foot_rear": p_foot_rear,
    }


@model
def easel_stand():
    """Removable slide-in rear easel leg (tilts frame 12° back, hidden behind frame).

    Modeled Z-up standing on its flat desk-contact foot (z=0) for support-free FDM printing!
    X = width (centered at 0), Y = rearward (+Y away from frame), Z = vertical up.
    """
    info = _easel_profile_points()
    back_pt = info["back_pt"]
    h_dove_bot = info["h_dove_bot"]
    h_dove_top = info["h_dove_top"]
    n_front = info["n_strut_front"]

    # Main easel strut body (trapezoidal side profile in Y-Z plane, extruded symmetrically in X)
    strut_w = 24.0
    p0 = info["p_foot_front"]
    p1 = info["p_foot_rear"]
    p2 = (p1[0], 6.0)  # clean 6 mm vertical heel at rear of foot (avoids fragile knife-edge!)
    p3 = info["p_top_rear"]
    p4 = info["p_top_front"]

    side_face = bd.Plane.YZ * bd.Polygon([p0, p1, p2, p3, p4], align=None)
    strut = bd.extrude(side_face, strut_w / 2.0, both=True)

    # Slight triangular weight-relief / minimalist cutout? Keep solid sleek profile or clean chamfers!
    # Add wider stabilizer foot pad at bottom (Z = 0..6 mm) for extra lateral stability
    foot_w = 48.0
    foot_pad = _box_bounds(
        -foot_w / 2.0, p0[0] + 2.0, 0.0,
        foot_w / 2.0, p1[0] - 1.0, 5.0,
    )
    # 45° chamfered wings joining foot_pad smoothly into strut (zero overhang!)
    # Actually foot_pad sits ON z=0, so its top face at z=5 simply steps INWARD to strut_w -> ZERO overhang!
    strut = strut + foot_pad

    # Male dovetail tongue along front face (mates with back_cover's dovetail groove!)
    # Groove wall obeys x_groove(n) = DOVE_W_BOT/2 - n for n in [0, DOVE_H].
    # Offset inward by 0.35 mm horizontally (~0.25 mm perpendicular clearance on 45° flanks)
    # and run the 45° flank cleanly into the strut front face (n = n_front) so there is no narrow step gap!
    dove_clr_x = 0.35
    n_tip = 0.25  # clearance from back_cover outer face
    x_tip = DOVE_W_BOT / 2.0 - n_tip - dove_clr_x         # 11.40 mm at n = 0.25
    x_root = DOVE_W_BOT / 2.0 - n_front - dove_clr_x      # 7.40 mm at n = 4.25 (at n=4.0: x=7.65 < 8.00)

    # Build dovetail bar in a frame-aligned plane (origin at back_pt(0, 0), +X = world X, +Y = u_n, +Z = u_h)
    th = info["th"]
    frame_back_plane = bd.Plane(
        origin=(0.0, 0.0, 0.0),
        x_dir=(1.0, 0.0, 0.0),
        z_dir=(0.0, math.sin(th), math.cos(th)),
    )
    h_top = h_dove_top - 0.3
    h_bot = h_dove_bot + 2.0  # starts cleanly inside the dovetail entry

    # 4-point trapezoidal dovetail extending 0.6 mm into strut for clean boolean union
    dove_poly = frame_back_plane.offset(h_bot) * bd.Polygon(
        (-x_tip, n_tip),
        (x_tip, n_tip),
        (x_root, n_front),
        (x_root, n_front + 0.6),
        (-x_root, n_front + 0.6),
        (-x_root, n_front),
        align=None,
    )
    tongue = bd.extrude(dove_poly, h_top - h_bot)

    # 45° self-supporting underside lead-in ramp beneath the tongue (from h_bot - 4.5 to h_bot)
    ramp_h = 4.5
    ramp_bot = frame_back_plane.offset(h_bot - ramp_h) * bd.Polygon(
        (-x_root, n_front - 0.02),
        (x_root, n_front - 0.02),
        (x_root, n_front),
        (x_root, n_front + 0.6),
        (-x_root, n_front + 0.6),
        (-x_root, n_front),
        align=None,
    )
    ramp_top = frame_back_plane.offset(h_bot) * bd.Polygon(
        (-x_tip, n_tip),
        (x_tip, n_tip),
        (x_root, n_front),
        (x_root, n_front + 0.6),
        (-x_root, n_front + 0.6),
        (-x_root, n_front),
        align=None,
    )
    ramp = bd.loft([ramp_bot, ramp_top], ruled=True)

    stand = (strut + tongue + ramp).clean()
    # Clip anything below z=0 just in case of numerical epsilon
    stand = (stand - _box_bounds(-100, -100, -20, 100, 100, 0.0)).clean()
    assert stand.is_valid, "easel_stand geometry is invalid"

    stand.label = "easel_stand"
    mat, col = _pla_material(COLOR_WOOD)
    stand.material = mat
    stand.color = col
    return stand


def _poke3_dummy_in_print_coords():
    """Reference BOOX Poke 3 body + screen + 90° USB-C plug/cable in frame print coordinates."""
    # Active e-ink screen face (0.3 mm thin plate at front of device, centered at x=0, y=0)
    scr = _box_bounds(
        -ACT_W / 2.0, -ACT_H / 2.0, Z_MAT1 + 0.05,
        ACT_W / 2.0, ACT_H / 2.0, Z_MAT1 + 0.35,
    )
    scr.label = "poke3_screen"
    scr.color = COLOR_SCREEN

    # Device body (z = Z_MAT1 + 0.05 .. Z_MAT1 + DEV_T, with screen pocket cut out so zero overlap)
    body_2d = bd.Plane.XY.offset(Z_MAT1 + 0.05) * bd.Pos(DEV_CX, 0.0) * bd.RectangleRounded(DEV_L, DEV_S, DEV_R)
    dev_body = (bd.extrude(body_2d, DEV_T - 0.05) - scr).clean()
    dev_body.label = "poke3_body"
    dev_body.color = COLOR_DEVICE

    # Representative 90° right-angle (L-shaped downward-bend) USB-C plug + cable
    # Plug head protrudes 12.0 mm past DEV_X_MIN (-82.7 mm -> -94.7 mm), thickness 7.4 mm, height 13 mm
    z_usb = Z_MAT1 + DEV_T / 2.0
    plug_head = _box_bounds(
        DEV_X_MIN - 12.0, USB_OFFSET_Y - 6.5, z_usb - 3.7,
        DEV_X_MIN - 0.1, USB_OFFSET_Y + 6.5, z_usb + 3.7,
    )
    # Strain relief + cable bending 90° downward (-Y) along channel, then curving out the back cover slot
    cable_down = (
        bd.Pos(DEV_X_MIN - 8.5, USB_OFFSET_Y - 30.0, z_usb)
        * bd.Rot(90, 0, 0)
        * bd.Cylinder(2.4, 52.0)
    )
    cable_exit = (
        bd.Pos(DEV_X_MIN - 8.5, -56.0, z_usb + 14.0)
        * bd.Cylinder(2.4, 28.0)
    )
    cable = (plug_head + cable_down + cable_exit).clean()
    cable.label = "usbc_90deg_cable"
    cable.color = COLOR_CABLE

    return [dev_body, scr, cable]


def _frame_to_standing_loc():
    """Rigid transform placing face-down print-coord frame parts into standing tilted desktop pose.

    Standing world coords:
      +X = right (viewer's right, USB-C chin side!)
      +Y = backward (away from viewer)
      +Z = vertical up (desk at Z=0)

    Mapping from print coords (x_p, y_p, z_p) to standing world:
      1. Shift bottom-rear corner (0, -OUTER_H/2, FRAME_DEPTH) to origin -> (x_p, y_p + OUTER_H/2, z_p - FRAME_DEPTH)
      2. Flip 180° around Y so front face faces -Z_tmp -> (-x_p, y_p + OUTER_H/2, FRAME_DEPTH - z_p)
      3. Stand upright & tilt backward by TILT_DEG around X:
         Rotate around X by (90° - TILT_DEG):
           y_tmp (= h) -> (0, h*sin(tilt), h*cos(tilt))
           z_tmp (= FRAME_DEPTH - z_p) -> (0, -z_tmp*cos(tilt), z_tmp*sin(tilt))
      Let's verify:
        - Bottom-rear edge (y_p = -OUTER_H/2, z_p = FRAME_DEPTH => h=0, z_tmp=0) -> (0, 0, 0)!
        - Top-rear edge (y_p = +OUTER_H/2, z_p = FRAME_DEPTH => h=OUTER_H, z_tmp=0) -> (0, H*sin, H*cos)!
        - Bottom-front edge (y_p = -OUTER_H/2, z_p = 0 => h=0, z_tmp=FRAME_DEPTH) -> (0, -D*cos, +D*sin)!
        - USB-C chin (-x_p > 0 for x_p < 0) -> +X (viewer's right)!
    """
    return (
        bd.Rot(90.0 - TILT_DEG, 0.0, 0.0)
        * bd.Rot(0.0, 180.0, 0.0)
        * bd.Pos(0.0, OUTER_H / 2.0, -FRAME_DEPTH)
    )


@model
def assembly():
    """Complete desktop gallery PokeFrame assembly with BOOX Poke 3 and 90° USB-C cable."""
    loc = _frame_to_standing_loc()

    of = loc * outer_frame().shape
    mi = loc * bd.Pos(0.0, 0.0, Z_MAT0) * mat_insert().shape
    bc = loc * bd.Pos(0.0, 0.0, Z_BACK0) * back_cover().shape
    es = easel_stand().shape  # already built directly in standing desktop coordinates!

    dummies = [loc * d for d in _poke3_dummy_in_print_coords()]

    # Verify standing contact at desk (Z >= -0.05 mm)
    bb_of = of.bounding_box()
    bb_es = es.bounding_box()
    assert abs(bb_of.min.Z) < 0.1, f"outer_frame bottom Z={bb_of.min.Z:.3f} should rest near 0"
    assert abs(bb_es.min.Z) < 0.1, f"easel_stand bottom Z={bb_es.min.Z:.3f} should rest near 0"

    return bd.Compound(
        children=[of, mi, bc, es, *dummies],
        label="pokeframe_assembly",
    )


if __name__ == "__main__":
    outer_frame()
    mat_insert()
    back_cover()
    easel_stand()
    assembly()
