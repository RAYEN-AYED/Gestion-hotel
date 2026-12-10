"""Tests de bout en bout d'Alcôve (Playwright, Chromium).

Lancement :  python tests/test_e2e.py
(variable FILTRE=<mot> pour ne lancer que certains scénarios)
Chaque scénario est joué en desktop (1440x900) et en mobile (390x844, tactile).
À la fin de chaque scénario : aucune erreur console et aucun débordement horizontal.
"""
import os
import re
import sys
import time
from datetime import datetime
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
URL = (ROOT / "index.html").as_uri()
FORMATS = {
    "desktop": dict(viewport={"width": 1440, "height": 900}),
    "mobile": dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2),
}
SCENARIOS = []


def scenario(title):
    def deco(fn):
        SCENARIOS.append((title, fn))
        return fn
    return deco


def is_mobile(page):
    return page.viewport_size["width"] < 800


def tap(page, locator):
    locator.scroll_into_view_if_needed()
    if is_mobile(page):
        locator.tap()
    else:
        locator.click()


def num(text):
    return int(re.sub(r"[^\d]", "", text) or 0)


def state(page, expr):
    return page.evaluate(f"(() => {{ const S = window.Alcove.state; return {expr}; }})()")


def last_toast(page):
    return page.locator("#toasts .toast").last


def drag(page, x0, y0, x1, y1, steps=12):
    page.mouse.move(x0, y0)
    page.mouse.down()
    page.mouse.move(x0 + (x1 - x0) * 0.2, y0 + (y1 - y0) * 0.2, steps=4)
    page.mouse.move(x1, y1, steps=steps)
    page.wait_for_timeout(80)
    page.mouse.up()
    page.wait_for_timeout(450)


def goto_gantt(page, floor=None):
    if floor is not None:
        b = page.locator(f"#ganttFloors button[data-f='{floor}']")
        tap(page, b)
    page.evaluate("window.scrollTo(0, document.getElementById('gantt').getBoundingClientRect().top + window.scrollY - 90)")
    page.wait_for_timeout(250)


FIND_MOVE = """(want) => {
  const A = window.Alcove, S = A.state;
  const sc = document.getElementById('ganttScroll').getBoundingClientRect();
  const lab = document.querySelector('.g-row .lab').getBoundingClientRect().width;
  const rows = [...document.querySelectorAll('.g-row')];
  const col = document.querySelector('.g-row .cell').getBoundingClientRect().width;
  const rh = rows[0].getBoundingClientRect().height;
  const vis = (x, y) => x > sc.left + lab + 4 && x < sc.right - 4 && y > 90 && y < innerHeight - 10;
  for (const bar of document.querySelectorAll('#gBars .bar:not(.locked)')) {
    const x = S.res.find(r => r.id == bar.dataset.id);
    if (x.start < 0 || x.start + x.nights > 14) continue;
    const br = bar.getBoundingClientRect();
    const gx = br.left + Math.min(14, br.width / 3), gy = br.top + br.height / 2;
    if (!vis(gx, gy)) continue;
    const ri = rows.findIndex(r => +r.dataset.room === x.room);
    for (const ds of [1, -1, 2, -2, 3, 0]) for (const dr of [0, 1, -1, 2, -2]) {
      if (!ds && !dr) continue;
      const ns = x.start + ds, nr = ri + dr;
      if (ns < 0 || ns > 13 || nr < 0 || nr >= rows.length) continue;
      const room = +rows[nr].dataset.room;
      const c = A.overlaps(room, ns, x.nights, x.id);
      const ok = !c && !(S.hk[room].s === 'maintenance' && ns === 0);
      if ((want === 'free') !== ok) continue;
      if (want === 'overlap' && !c) continue;
      const tx = gx + ds * col, ty = gy + dr * rh;
      if (!vis(tx, ty)) continue;
      return { id: x.id, x0: gx, y0: gy, x1: tx, y1: ty, room, start: ns, oroom: x.room, ostart: x.start };
    }
  }
  return null;
}"""


# ---------------------------------------------------------------- Scénarios
@scenario("Chargement : titre, hôtel 3D, indicateurs, planning, simulateur et chambres affichés")
def t_load(page):
    expect(page).to_have_title(re.compile("Alcôve"))
    expect(page.locator("h1")).to_contain_text("parfaitement orchestré")
    assert page.locator("#towerRig .win").count() == 30
    assert page.locator("#towerRig .fl[data-floor]").count() == 5
    assert page.locator("#floorPick button").count() == 5
    expect(page.locator("#fcKicker")).to_have_text("Étage 3")
    occ = state(page, "S.res.filter(x => x.start <= 0 && x.start + x.nights > 0).length")
    expect(page.locator("#heroOcc")).to_have_text(str(occ))
    expect(page.locator("#kpiOcc")).to_have_text(str(round(occ / 30 * 100)), timeout=4000)
    assert page.locator("#forecastChart .fc-dot").count() == 14
    assert page.locator("#gBars .bar").count() > 20
    assert page.locator("#trayList .titem").count() == 3
    expect(page.locator("#trayCount")).to_have_text("3")
    assert page.locator("#plan .room").count() == 6
    assert page.locator("#types .type").count() == 4
    assert page.locator("#simChart .mbar").count() == 12
    page.wait_for_timeout(900)
    assert num(page.locator("#simTotal").inner_text()) > 1_000_000
    assert page.locator("#feed li").count() >= 2


@scenario("Aucun débordement horizontal sur toute la page")
def t_overflow(page):
    for sel in ["#accueil", "#direct", "#planning", "#chambres", "#revenus", "#reserver"]:
        page.locator(sel).scroll_into_view_if_needed()
        page.wait_for_timeout(150)
        w = page.evaluate("document.documentElement.scrollWidth")
        assert w <= page.viewport_size["width"], f"débordement {w}px dans {sel}"


@scenario("Hôtel 3D : rotation au glisser, choix d'étage, vue éclatée et rotation auto")
def t_tower(page):
    page.locator("#tower").scroll_into_view_if_needed()
    tap(page, page.locator("#spinBtn"))
    expect(page.locator("#spinBtn")).to_have_attribute("aria-pressed", "false")
    before = page.eval_on_selector("#towerRig", "e => e.style.transform")
    page.wait_for_timeout(300)
    assert page.eval_on_selector("#towerRig", "e => e.style.transform") == before, "la tour tourne encore"
    box = page.locator("#tower").bounding_box()
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] * 0.55
    drag(page, cx - 60, cy, cx + 80, cy + 20)
    after = page.eval_on_selector("#towerRig", "e => e.style.transform")
    assert after != before, "la rotation au glisser ne change rien"
    tap(page, page.locator("#floorPick button[data-f='5']"))
    expect(page.locator("#floorPick button[data-f='5']")).to_have_attribute("aria-checked", "true")
    expect(page.locator("#fcKicker")).to_have_text("Étage 5")
    expect(page.locator("#fcTitle")).to_have_text("Suite Alcôve")
    expect(page.locator("#towerRig .fl[data-floor='5']")).to_have_class(re.compile("is-sel"))
    expect(page.locator("#towerRig .fl[data-floor='2']")).to_have_class(re.compile("is-dim"))
    # clavier
    page.locator("#floorPick button[data-f='5']").focus()
    page.keyboard.press("ArrowLeft")
    expect(page.locator("#fcKicker")).to_have_text("Étage 4")
    # vue éclatée : les étages s'écartent
    y_before = page.eval_on_selector("#towerRig .fl[data-floor='5']", "e => e.style.transform")
    tap(page, page.locator("#explodeBtn"))
    expect(page.locator("#explodeBtn")).to_have_attribute("aria-pressed", "true")
    y_after = page.eval_on_selector("#towerRig .fl[data-floor='5']", "e => e.style.transform")
    assert y_before != y_after
    # le total de l'étage correspond à 6 chambres
    stats = page.locator("#fcStats b").all_inner_texts()
    assert sum(int(s) for s in stats) == 6
    tap(page, page.locator("#spinBtn"))
    expect(page.locator("#spinBtn")).to_have_attribute("aria-pressed", "true")
    page.wait_for_timeout(300)
    assert page.eval_on_selector("#towerRig", "e => e.style.transform") != after


@scenario("Hôtel 3D : clic sur un étage de la tour, info-bulle et lien « Gérer l'étage »")
def t_tower_click(page):
    tap(page, page.locator("#spinBtn"))
    page.locator("#tower").scroll_into_view_if_needed()
    win = page.locator("#towerRig .fl[data-floor='3'] .win").first
    box = win.bounding_box()
    page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    expect(page.locator("#towerTip")).to_be_visible()
    expect(page.locator("#towerTip")).to_contain_text(re.compile(r"Chambre 30\d"))
    expect(page.locator("#fcKicker")).to_have_text("Étage 3")
    tap(page, page.locator("#floorPick button[data-f='2']"))
    tap(page, page.locator("#fcGo"))
    expect(page.locator("#hkTab2")).to_have_attribute("aria-selected", "true")
    expect(page.locator("#plan .room").first).to_contain_text("201")


@scenario("Thème clair / sombre mémorisé après rechargement")
def t_theme(page):
    html = page.locator("html")
    expect(html).to_have_attribute("data-theme", "dark")
    tap(page, page.locator("#themeBtn"))
    expect(html).to_have_attribute("data-theme", "light")
    expect(page.locator("#themeBtn")).to_have_attribute("aria-label", "Passer au thème sombre")
    page.reload()
    expect(page.locator("html")).to_have_attribute("data-theme", "light")
    tap(page, page.locator("#themeBtn"))
    expect(page.locator("html")).to_have_attribute("data-theme", "dark")


@scenario("Navigation : liens d'ancre et menu mobile")
def t_nav(page):
    if is_mobile(page):
        expect(page.locator("#nav")).not_to_have_class(re.compile("open"))
        page.locator("#burger").click()
        expect(page.locator("#nav")).to_have_class(re.compile("open"))
        expect(page.locator("#burger")).to_have_attribute("aria-expanded", "true")
    page.locator("#nav a[href='#revenus']").click()
    page.wait_for_timeout(1200)
    top = page.evaluate("document.getElementById('revenus').getBoundingClientRect().top")
    assert abs(top) < 80, f"section mal positionnée ({top})"
    if is_mobile(page):
        expect(page.locator("#nav")).not_to_have_class(re.compile("open"))
    expect(page.locator("#topbar")).to_have_class(re.compile("scrolled"))


@scenario("Planning : glisser-déposer d'un séjour vers une date et une chambre libres")
def t_gantt_move(page):
    goto_gantt(page)
    m = page.evaluate(FIND_MOVE, "free")
    assert m, "aucun déplacement libre trouvé"
    fc_before = page.eval_on_selector("#forecastChart .fc-line", "e => e.getAttribute('d')")
    drag(page, m["x0"], m["y0"], m["x1"], m["y1"])
    got = state(page, f"S.res.find(x => x.id === {m['id']})")
    assert got["room"] == m["room"] and got["start"] == m["start"], f"séjour non déplacé : {got} au lieu de {m}"
    expect(last_toast(page)).to_contain_text(f"chambre {m['room']}")
    expect(page.locator(f"#gBars .bar[data-id='{m['id']}']")).to_have_attribute("aria-label", re.compile(f"chambre {m['room']}"))
    if m["start"] != m["ostart"]:
        expect(page.locator("#forecastChart .fc-line")).not_to_have_attribute("d", fc_before)
    saved = page.evaluate("JSON.parse(localStorage.getItem('alcove-state-v1')).res.find(x => x.id === %d)" % m["id"])
    assert saved["room"] == m["room"]


@scenario("Planning : chevauchement refusé, le séjour revient à sa place")
def t_gantt_overlap(page):
    goto_gantt(page)
    m = page.evaluate(FIND_MOVE, "overlap")
    assert m, "aucun chevauchement testable trouvé"
    drag(page, m["x0"], m["y0"], m["x1"], m["y1"])
    got = state(page, f"S.res.find(x => x.id === {m['id']})")
    assert got["room"] == m["oroom"] and got["start"] == m["ostart"], "le séjour a été déplacé malgré le chevauchement"
    expect(last_toast(page)).to_have_class(re.compile("bad"))
    expect(last_toast(page)).to_contain_text("Chevauchement")


@scenario("Planning : étirer un séjour pour ajouter des nuits")
def t_gantt_resize(page):
    goto_gantt(page)
    info = page.evaluate("""() => {
      const A = window.Alcove, S = A.state;
      const sc = document.getElementById('ganttScroll').getBoundingClientRect();
      const col = document.querySelector('.g-row .cell').getBoundingClientRect().width;
      for (const bar of document.querySelectorAll('#gBars .bar')) {
        const x = S.res.find(r => r.id == bar.dataset.id);
        if (x.start + x.nights + 1 > 14 || A.overlaps(x.room, x.start, x.nights + 1, x.id)) continue;
        const g = bar.querySelector('.grip').getBoundingClientRect();
        const gx = g.left + g.width / 2, gy = g.top + g.height / 2;
        if (gx + col > sc.right - 4 || gx < sc.left + 90 || gy < 90 || gy > innerHeight - 10) continue;
        return { id: x.id, nights: x.nights, gx, gy, col };
      }
      return null; }""")
    assert info, "aucun séjour extensible visible"
    drag(page, info["gx"], info["gy"], info["gx"] + info["col"], info["gy"])
    n = state(page, f"S.res.find(x => x.id === {info['id']}).nights")
    assert n == info["nights"] + 1, f"{n} nuits au lieu de {info['nights'] + 1}"
    expect(last_toast(page)).to_contain_text(f"{n} nuits")


@scenario("Planning : déplacer et prolonger au clavier (flèches, Maj + flèches)")
def t_gantt_keys(page):
    goto_gantt(page, 1)
    pick = page.evaluate("""() => {
      const A = window.Alcove, S = A.state;
      for (const bar of document.querySelectorAll('#gBars .bar:not(.locked)')) {
        const x = S.res.find(r => r.id == bar.dataset.id);
        if (x.start + x.nights + 1 <= 14 && !A.overlaps(x.room, x.start + 1, x.nights, x.id) && !A.overlaps(x.room, x.start + 1, x.nights + 1, x.id)) return x.id;
      }
      return null; }""")
    assert pick, "aucun séjour déplaçable au clavier"
    s0 = state(page, f"S.res.find(x => x.id === {pick})")
    bar = page.locator(f"#gBars .bar[data-id='{pick}']")
    bar.focus()
    page.keyboard.press("ArrowRight")
    expect(page.locator(f"#gBars .bar[data-id='{pick}']")).to_be_focused()
    assert state(page, f"S.res.find(x => x.id === {pick}).start") == s0["start"] + 1
    page.keyboard.press("Shift+ArrowRight")
    assert state(page, f"S.res.find(x => x.id === {pick}).nights") == s0["nights"] + 1
    page.keyboard.press("Shift+ArrowLeft")
    page.keyboard.press("ArrowLeft")
    s1 = state(page, f"S.res.find(x => x.id === {pick})")
    assert (s1["start"], s1["nights"]) == (s0["start"], s0["nights"])
    expect(page.locator("#ganttLive")).not_to_be_empty()


@scenario("Planning : séjour en cours verrouillé, filtre par étage")
def t_gantt_locked(page):
    goto_gantt(page, 3)
    assert page.locator("#ganttGrid .g-row").count() == 6
    rooms = page.locator("#ganttGrid .g-row").evaluate_all("rs => rs.map(r => +r.dataset.room)")
    assert all(300 < r < 400 for r in rooms)
    goto_gantt(page, 0)
    assert page.locator("#ganttGrid .g-row").count() == 30
    goto_gantt(page)
    locked = page.locator("#gBars .bar.locked").first
    lid = int(locked.get_attribute("data-id"))
    s0 = state(page, f"S.res.find(x => x.id === {lid})")
    box = locked.bounding_box()
    drag(page, box["x"] + 12, box["y"] + box["height"] / 2, box["x"] + 12, box["y"] + box["height"] / 2 + 90)
    s1 = state(page, f"S.res.find(x => x.id === {lid})")
    assert s1["room"] == s0["room"] and s1["start"] == s0["start"]
    expect(last_toast(page)).to_contain_text("Séjour en cours")


@scenario("Planning : glisser un séjour « à placer » dans une chambre (catégorie vérifiée)")
def t_tray_drop(page):
    goto_gantt(page, 4)
    item = page.locator("#trayList .titem").first
    expect(item).to_contain_text("Famille Rossi")
    item.scroll_into_view_if_needed()
    t = state(page, "S.tray[0]")
    target = page.evaluate("""(t) => {
      const A = window.Alcove, S = A.state;
      for (const r of document.querySelectorAll('.g-row')) {
        const no = +r.dataset.room;
        if (!A.overlaps(no, t.start, t.nights) && !(S.hk[no].s === 'maintenance' && t.start === 0)) {
          const b = r.getBoundingClientRect(); const sc = document.getElementById('ganttScroll').getBoundingClientRect();
          return { no, x: sc.left + sc.width / 2, y: b.top + b.height / 2 };
        }
      }
      return null; }""", t)
    assert target, "aucune chambre deluxe libre"
    ib = item.bounding_box()
    if target["y"] > page.viewport_size["height"] - 10:
        page.mouse.wheel(0, 0)
    drag(page, ib["x"] + 30, ib["y"] + 20, target["x"], target["y"], steps=16)
    placed = state(page, f"S.res.find(x => x.id === {t['id']})")
    assert placed and placed["room"] == target["no"], f"séjour non placé ({placed})"
    expect(page.locator("#trayN")).to_have_text("2")
    expect(page.locator("#trayCount")).to_have_text("2")
    expect(last_toast(page)).to_contain_text(f"chambre {target['no']}")
    # Une suite ne peut pas aller dans une chambre classique (via la modale, seules les suites libres sont proposées)
    suite = page.locator("#trayList .titem", has_text="Laurent")
    tap(page, suite)
    expect(page.locator("#modal")).to_be_visible()
    opts = page.locator("#tRoom option").all_inner_texts()
    assert opts and all(o.startswith("5") for o in opts), opts
    tap(page, page.locator("#tPlace"))
    expect(page.locator("#modal")).to_be_hidden()
    expect(page.locator("#trayN")).to_have_text("1")


@scenario("Planning : catégorie inférieure refusée au dépôt")
def t_tray_refuse(page):
    goto_gantt(page, 1)
    item = page.locator("#trayList .titem", has_text="Rossi")
    item.scroll_into_view_if_needed()
    row = page.locator("#ganttGrid .g-row").first
    rb, ib = row.bounding_box(), item.bounding_box()
    sc = page.locator("#ganttScroll").bounding_box()
    drag(page, ib["x"] + 30, ib["y"] + 20, sc["x"] + sc["width"] / 2, rb["y"] + rb["height"] / 2, steps=16)
    expect(last_toast(page)).to_contain_text("Catégorie inférieure")
    expect(page.locator("#trayN")).to_have_text("3")


@scenario("Planning : fiche séjour (arrivée, +1 jour, annulation en deux temps, Échap)")
def t_res_modal(page):
    goto_gantt(page)
    rid = state(page, "(S.res.find(x => x.start === 0 && !x.checkedIn) || {}).id")
    assert rid, "aucune arrivée du jour"
    room = state(page, f"S.res.find(x => x.id === {rid}).room")
    page.evaluate(f"document.querySelector('#gBars .bar[data-id=\"{rid}\"]').scrollIntoView({{block:'center', inline:'center'}})")
    tap(page, page.locator(f"#gBars .bar[data-id='{rid}']"))
    expect(page.locator("#modal")).to_be_visible()
    expect(page.locator("#modalTitle")).not_to_be_empty()
    arr_before = page.locator("#kpiArrS").inner_text()
    tap(page, page.locator("[data-act='checkin']"))
    expect(page.locator("#modal")).to_be_hidden()
    assert state(page, f"S.res.find(x => x.id === {rid}).checkedIn") is True
    expect(page.locator("#kpiArrS")).not_to_have_text(arr_before)
    expect(page.locator(f"#gBars .bar[data-id='{rid}'] .in")).to_be_attached()
    assert state(page, f"S.hk[{room}].s") == "propre"
    # autre séjour futur : +1 jour via la fiche
    fid = page.evaluate("""() => { const A = window.Alcove, S = A.state;
      const x = S.res.find(x => x.start >= 1 && x.start + x.nights < 14 && !A.overlaps(x.room, x.start + 1, x.nights, x.id) && !A.overlaps(x.room, x.start + 1, x.nights + 0, x.id));
      return x ? x.id : null; }""")
    st0 = state(page, f"S.res.find(x => x.id === {fid}).start")
    page.evaluate(f"document.querySelector('#gBars .bar[data-id=\"{fid}\"]').scrollIntoView({{block:'center', inline:'center'}})")
    tap(page, page.locator(f"#gBars .bar[data-id='{fid}']"))
    tap(page, page.locator("[data-act='next']"))
    expect(page.locator("#modal")).to_be_hidden()
    assert state(page, f"S.res.find(x => x.id === {fid}).start") == st0 + 1
    # annulation en deux temps
    page.evaluate(f"document.querySelector('#gBars .bar[data-id=\"{fid}\"]').scrollIntoView({{block:'center', inline:'center'}})")
    tap(page, page.locator(f"#gBars .bar[data-id='{fid}']"))
    c = page.locator("[data-act='cancel']")
    tap(page, c)
    expect(c).to_have_text("Confirmer l'annulation")
    assert state(page, f"!!S.res.find(x => x.id === {fid})") is True
    tap(page, c)
    expect(page.locator("#modal")).to_be_hidden()
    assert state(page, f"!!S.res.find(x => x.id === {fid})") is False
    expect(page.locator(f"#gBars .bar[data-id='{fid}']")).to_have_count(0)
    # Échap et focus piégé
    bar = page.locator("#gBars .bar").first
    bar.focus()
    page.keyboard.press("Enter")
    expect(page.locator("#modal")).to_be_visible()
    for _ in range(12):
        page.keyboard.press("Tab")
    assert page.evaluate("document.querySelector('.modal__box').contains(document.activeElement)")
    page.keyboard.press("Escape")
    expect(page.locator("#modal")).to_be_hidden()


@scenario("Chambres : état du ménage, assignation, répercussion sur l'hôtel 3D et les compteurs")
def t_housekeeping(page):
    page.locator("#chambres").scroll_into_view_if_needed()
    tap(page, page.locator("#hkTab2"))
    free = page.evaluate("""() => { const A = window.Alcove;
      for (let i = 1; i <= 6; i++) { const no = 200 + i; if (A.status(no) === 'free') return no; }
      for (let i = 1; i <= 6; i++) { const no = 200 + i; if (A.status(no) !== 'occ') return no; } return null; }""")
    assert free, "aucune chambre libre à l'étage 2"
    maint_before = num(page.locator("#hkSum .hks[data-k='maint'] b").inner_text())
    tap(page, page.locator(f"#plan .room[data-room='{free}']"))
    expect(page.locator("#rsTitle")).to_have_text(f"Chambre {free}")
    expect(page.locator("#rsArt svg")).to_be_attached()
    tap(page, page.locator("#rsStates button[data-hk='maintenance']"))
    expect(page.locator(f"#towerRig .win[data-room='{free}']")).to_have_class(re.compile("s-maint"))
    expect(page.locator(f"#plan .room[data-room='{free}']")).to_contain_text("Maintenance")
    expect(page.locator("#hkSum .hks[data-k='maint'] b")).to_have_text(str(maint_before + 1))
    expect(page.locator("#hkNote")).to_contain_text(f"Chambre {free}")
    tap(page, page.locator("#rsStates button[data-hk='nettoyer']"))
    expect(page.locator(f"#towerRig .win[data-room='{free}']")).to_have_class(re.compile("s-clean"))
    expect(page.locator("#rsStates button[data-hk='nettoyer']")).to_have_attribute("aria-pressed", "true")
    page.locator("#rsStaff").select_option("Sonia")
    expect(page.locator(f"#plan .room[data-room='{free}'] .stf")).to_have_text("Sonia")
    # tout l'étage propre
    tap(page, page.locator("#cleanFloor"))
    expect(page.locator("#hkNote")).to_contain_text("passée")
    assert state(page, "[201,202,203,204,205,206].every(n => S.hk[n].s !== 'nettoyer')")
    expect(page.locator(f"#towerRig .win[data-room='{free}']")).to_have_class(re.compile("s-free"))
    tap(page, page.locator("#cleanFloor"))
    expect(page.locator("#hkNote")).to_have_text("Rien à nettoyer sur cet étage.")
    # onglets au clavier
    page.locator("#hkTab2").focus()
    page.keyboard.press("ArrowRight")
    expect(page.locator("#hkTab3")).to_have_attribute("aria-selected", "true")
    expect(page.locator("#plan .room").first).to_contain_text("301")


@scenario("En direct : indicateurs recalculés, info-bulle de la prévision, fil de la réception")
def t_live(page):
    page.locator("#direct").scroll_into_view_if_needed()
    page.wait_for_timeout(1000)
    dot = page.locator("#forecastChart .fc-dot").nth(3)
    if is_mobile(page):
        dot.focus()
    else:
        dot.hover()
    expect(page.locator("#forecastTip")).to_be_visible()
    expect(page.locator("#forecastTip")).to_contain_text("%")
    rev = num(page.locator("#kpiRev").inner_text())
    exp = state(page, "Math.round(S.res.filter(x => x.start <= 0 && x.start + x.nights > 0).reduce((s, x) => s + ({1:280,2:280,3:360,4:480,5:720})[Math.floor(x.room / 100)], 0) / 30)")
    assert rev == exp, f"RevPAR {rev} au lieu de {exp}"
    n0 = page.locator("#feed li").count()
    page.wait_for_timeout(4800)
    assert page.locator("#feed li").count() > n0 or n0 == 5
    expect(page.locator("#searchNow")).to_contain_text("/ min")


@scenario("Revenus : curseurs, scénarios prêts à l'emploi, graphique et info-bulles")
def t_sim(page):
    page.locator("#revenus").scroll_into_view_if_needed()
    page.wait_for_timeout(800)
    t0 = num(page.locator("#simTotal").inner_text())
    page.locator("#sPrice").fill("600")
    page.wait_for_timeout(800)
    expect(page.locator("#oPrice")).to_have_text("600 DT")
    t1 = num(page.locator("#simTotal").inner_text())
    assert t1 > t0, f"{t1} <= {t0}"
    expect(page.locator("#simPresets button.on")).to_have_count(0)
    page.locator("#sDirect").fill("100")
    page.wait_for_timeout(800)
    saved = num(page.locator("#simSaved").inner_text())
    assert saved > 0
    tap(page, page.locator("#simPresets button[data-p='prudent']"))
    expect(page.locator("#oOcc")).to_have_text("58 %")
    page.wait_for_timeout(800)
    t2 = num(page.locator("#simTotal").inner_text())
    tap(page, page.locator("#simPresets button[data-p='ambitieux']"))
    page.wait_for_timeout(800)
    assert num(page.locator("#simTotal").inner_text()) > t2
    expect(page.locator("#simPeak")).to_have_text("Pic : août")
    bar = page.locator("#simChart .mbar").nth(7)
    if is_mobile(page):
        bar.focus()
    else:
        bar.hover()
    expect(page.locator("#simTip")).to_contain_text("août")


@scenario("Réservation : dates, voyageurs, capacité, chambre, options et total")
def t_book_flow(page):
    page.locator("#reserver").scroll_into_view_if_needed()
    tap(page, page.locator("#calNext"))
    days = page.locator("#calGrid button:not([disabled])")
    tap(page, days.nth(4))
    expect(page.locator("#calSel")).to_contain_text("choisissez la date de départ")
    tap(page, days.nth(7))
    expect(page.locator("#calSel")).to_contain_text("3 nuits")
    assert page.locator("#calGrid button.in-range").count() == 2
    # capacité : 4 adultes => seule la suite reste disponible
    for _ in range(2):
        tap(page, page.locator("[data-step='ad'][data-d='1']"))
    expect(page.locator("#nAd")).to_have_text("4")
    expect(page.locator(".type[data-type='classique']")).to_have_attribute("aria-disabled", "true")
    page.locator(".type[data-type='classique']").dispatch_event("click")
    expect(last_toast(page)).to_contain_text("au maximum")
    expect(page.locator(".type[data-type='classique']")).to_have_attribute("aria-checked", "false")
    tap(page, page.locator(".type[data-type='suite']"))
    expect(page.locator(".type[data-type='suite']")).to_have_attribute("aria-checked", "true")
    page.wait_for_timeout(700)
    # 720 x 3 + taxe 3 x 4 x 3
    expect(page.locator("#sumTotal")).to_have_text(re.compile(r"2\s?196 DT"))
    tap(page, page.locator(".opt:has(input[value='breakfast'])"))
    page.wait_for_timeout(700)
    # + 35 x 4 pers x 3 nuits = 420
    expect(page.locator("#sumTotal")).to_have_text(re.compile(r"2\s?616 DT"))
    tap(page, page.locator(".opt:has(input[value='transfer'])"))
    page.wait_for_timeout(700)
    expect(page.locator("#sumTotal")).to_have_text(re.compile(r"2\s?676 DT"))
    # trop de voyageurs pour la chambre choisie => sélection annulée
    tap(page, page.locator("[data-step='ch'][data-d='1']"))
    expect(page.locator(".type[aria-checked='true']")).to_have_count(0)
    expect(page.locator("#sumList")).to_contain_text("Choisissez une chambre")
    tap(page, page.locator("#calPrev"))
    expect(page.locator("#calPrev")).to_be_disabled()


@scenario("Réservation : messages d'erreur champ par champ")
def t_book_errors(page):
    page.locator("#reserver").scroll_into_view_if_needed()
    n0 = state(page, "S.res.length + S.tray.length")
    tap(page, page.locator("#bookBtn"))
    expect(page.locator("#eName")).to_have_text("Indiquez votre nom.")
    expect(page.locator("#eMail")).to_have_text("Indiquez votre e-mail.")
    expect(page.locator("#eTel")).to_have_text("Indiquez votre téléphone.")
    expect(page.locator("#eCgv")).not_to_be_empty()
    expect(page.locator("#eDates")).to_have_text("Choisissez vos dates de séjour.")
    expect(page.locator("#fName")).to_be_focused()
    page.locator("#fName").fill("Sarra")
    page.locator("#fMail").fill("sarra@exemple")
    page.locator("#fTel").fill("12 34")
    tap(page, page.locator("#bookBtn"))
    expect(page.locator("#eName")).to_have_text("Indiquez votre prénom et votre nom.")
    expect(page.locator("#eMail")).to_have_text("Cette adresse e-mail n'est pas valide.")
    expect(page.locator("#eTel")).to_contain_text("Numéro invalide")
    expect(page.locator("#fMail")).to_have_attribute("aria-invalid", "true")
    expect(page.locator("#modal")).to_be_hidden()
    assert state(page, "S.res.length + S.tray.length") == n0


@scenario("Réservation : demande valide, code de confirmation et séjour ajouté au planning")
def t_book_ok(page):
    page.locator("#reserver").scroll_into_view_if_needed()
    n0 = state(page, "S.res.length")
    free = page.evaluate("[401,402,403,404,405,406].some(n => !window.Alcove.overlaps(n, 1, 2))")
    days = page.locator("#calGrid button:not([disabled])")
    tap(page, days.nth(1))
    tap(page, days.nth(3))
    tap(page, page.locator(".type[data-type='deluxe']"))
    page.locator("#fName").fill("Sarra Ben Ali")
    page.locator("#fMail").fill("sarra@exemple.tn")
    page.locator("#fTel").fill("+216 20 123 456")
    tap(page, page.locator("#fCgv"))
    tap(page, page.locator("#bookBtn"))
    expect(page.locator("#modal")).to_be_visible()
    expect(page.locator("#bookCode")).to_have_text(re.compile(r"^ALC-\d{4}$"))
    expect(page.locator("#modalTitle")).to_have_text("Merci, Sarra !")
    if free:
        expect(page.locator("#bookWhere")).to_contain_text("Chambre 4")
        x = state(page, "S.res.find(x => x.guest === 'Sarra Ben Ali' && x.channel === 'direct')")
        assert x and 400 < x["room"] < 500 and x["start"] == 1 and x["nights"] == 2, x
        assert state(page, "S.res.length") == n0 + 1
        expect(page.locator(f"#gBars .bar[data-id='{x['id']}']")).to_be_attached()
    else:
        expect(page.locator("#bookWhere")).to_contain_text("à placer")
        expect(page.locator("#trayN")).to_have_text("4")
        expect(page.locator("#trayList")).to_contain_text("Sarra Ben Ali")
    expect(page.locator("#feed li").first).to_contain_text("Sarra Ben Ali")
    tap(page, page.locator("#modalBody a[href='#planning']"))
    expect(page.locator("#modal")).to_be_hidden()
    # formulaire remis à zéro
    expect(page.locator("#fName")).to_have_value("")
    expect(page.locator("#sumTotal")).to_have_text("0 DT")


@scenario("Sauvegarde : modifications conservées au rechargement, puis réinitialisation")
def t_persist(page):
    page.locator("#chambres").scroll_into_view_if_needed()
    v0 = state(page, "S.hk[101].s")
    tap(page, page.locator("#plan .room[data-room='101']"))
    tap(page, page.locator("#rsStates button[data-hk='maintenance']"))
    page.reload()
    assert state(page, "S.hk[101].s") == "maintenance"
    expect(page.locator("#towerRig .win[data-room='101']")).to_have_class(re.compile("s-maint"))
    tap(page, page.locator("#resetBtn"))
    expect(last_toast(page)).to_have_text("Démo réinitialisée.")
    assert state(page, "S.hk[101].s") == v0
    expect(page.locator("#towerRig .win[data-room='101']")).not_to_have_class(re.compile("s-maint"))
    assert page.evaluate("localStorage.getItem('alcove-state-v1') !== null")
    expect(page.locator("#trayN")).to_have_text("3")


@scenario("Accessibilité : lien d'évitement, libellés, boutons nommés, langue")
def t_a11y(page):
    expect(page.locator("html")).to_have_attribute("lang", "fr")
    page.keyboard.press("Tab")
    expect(page.locator(".skip")).to_be_focused()
    unnamed = page.evaluate("""() => [...document.querySelectorAll('button, a[href]')].filter(b =>
        !(b.getAttribute('aria-label') || b.textContent.trim())).length""")
    assert unnamed == 0, f"{unnamed} boutons sans nom"
    unlabeled = page.evaluate("""() => [...document.querySelectorAll('input, select')].filter(i =>
        !(i.closest('label') || i.getAttribute('aria-label') || document.querySelector(`label[for="${i.id}"]`))).length""")
    assert unlabeled == 0, f"{unlabeled} champs sans libellé"
    assert page.locator("h1").count() == 1
    assert page.locator("main section h2").count() == 5
    expect(page.locator("#hkTabs [role='tab']")).to_have_count(5)


# ---------------------------------------------------------------- Lanceur
def run():
    results = []
    t0 = time.time()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for fmt, opts in FORMATS.items():
            for title, fn in SCENARIOS:
                if os.environ.get("FILTRE") and os.environ["FILTRE"] not in title:
                    continue
                ctx = browser.new_context(locale="fr-FR", **opts)
                page = ctx.new_page()
                errors = []
                page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: errors.append(str(e)))
                ok, msg = True, ""
                try:
                    page.goto(URL)
                    page.wait_for_load_state("load")
                    fn(page)
                    assert not errors, f"erreurs console : {errors}"
                    w = page.evaluate("document.documentElement.scrollWidth")
                    assert w <= opts["viewport"]["width"], f"débordement horizontal ({w}px)"
                except Exception as e:  # noqa: BLE001
                    ok, msg = False, ((str(e).strip().splitlines() or [repr(e)])[0])[:300]
                results.append((fmt, title, ok, msg))
                print(("OK  " if ok else "ÉCHEC"), fmt, "—", title, ("" if ok else "→ " + msg))
                ctx.close()
        browser.close()
    dur = time.time() - t0
    passed = sum(r[2] for r in results)
    lines = [
        "# Résultats des tests — Alcôve",
        "",
        f"- Date : {datetime.now():%Y-%m-%d %H:%M}",
        "- Outil : Playwright (Chromium), fichier ouvert en local (`file://`)",
        "- Formats : desktop 1440×900 et mobile 390×844 (tactile activé)",
        "- Contrôles ajoutés à chaque test : aucune erreur console, aucun débordement horizontal",
        f"- **Résultat : {passed}/{len(results)} réussis** ({dur:.0f} s)",
        "",
        "| Format | Scénario | Résultat |",
        "|---|---|---|",
    ]
    for fmt, title, ok, msg in results:
        lines.append(f"| {fmt} | {title} | {'✅' if ok else '❌ ' + msg.replace('|', '/')} |")
    (Path(__file__).parent / "RESULTATS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\n{passed}/{len(results)} réussis")
    return passed == len(results)


if __name__ == "__main__":
    sys.exit(0 if run() else 1)
