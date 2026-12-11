"""Tests de bout en bout d'Alcôve (Playwright, Chromium) — le vrai serveur, les 4 rôles.

Lancement :  python tests/test_e2e.py
Le serveur est démarré automatiquement sur une base de test temporaire.
Chaque scénario est joué en desktop (1440x900) et en mobile (390x844, tactile).
À la fin de chaque scénario : aucune erreur console et aucun débordement horizontal.
"""
import json
import os
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
from datetime import date, datetime, timedelta
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
PW = "Alcove#2026"
FORMATS = {
    "desktop": dict(viewport={"width": 1440, "height": 900}),
    "mobile": dict(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2),
}
SCENARIOS = []
SHARED = {}


def scenario(title):
    def deco(fn):
        SCENARIOS.append((title, fn))
        return fn
    return deco


# ------------------------------------------------------------------ outils
class Env:
    def __init__(self, browser, base, fmt, db):
        self.browser, self.base, self.fmt, self.db = browser, base, fmt, db
        self.pages, self.errors = [], []

    def page(self):
        ctx = self.browser.new_context(locale="fr-FR", **FORMATS[self.fmt])
        pg = ctx.new_page()
        pg.on("console", lambda m: self.errors.append(m.text) if m.type == "error" and not re.search(r"status of 4\d\d", m.text) else None)
        pg.on("pageerror", lambda e: self.errors.append(str(e)))
        self.pages.append(pg)
        return pg

    @property
    def mobile(self):
        return self.fmt == "mobile"

    def close(self):
        for p in self.pages:
            p.context.close()


def login(pg, base, email, password=PW):
    pg.goto(base + "/app#/connexion")
    pg.wait_for_selector("#loginF")
    pg.fill("#loginF [name=email]", email)
    pg.fill("#loginF [name=password]", password)
    pg.click("#loginF button[type=submit]")
    expect(pg.locator("#bar")).to_be_visible()


def nav(pg, env, route):
    pg.goto(env.base + "/app#/" + route)
    pg.wait_for_timeout(250)


def api(pg, method, path, body=None):
    return pg.evaluate("""async ([m, p, b]) => { const r = await fetch('/api' + p, { method: m, headers: { 'X-Alcove': '1', 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); let d = null; try { d = await r.json(); } catch {} return { status: r.status, data: d }; }""", [method, path, body])


def tap(env, loc):
    loc.scroll_into_view_if_needed()
    if env.mobile:
        loc.tap()
    else:
        loc.click()


def toast(pg):
    return pg.locator("#toasts .toast").last


def uniq():
    return str(int(time.time() * 1000))[-8:]


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def overdue_booking(env):
    """Crée un séjour en cours dont le départ était hier (clé non rendue) dans une chambre libre."""
    con = sqlite3.connect(env.db, timeout=10)
    t = date.today()
    busy = {r[0] for r in con.execute("SELECT room_id FROM bookings WHERE status IN ('en_attente','confirmee','en_cours') AND start_date <= ? AND (end_date > ? OR status='en_cours')", (str(t + timedelta(days=1)), str(t)))}
    room = next(r for r in con.execute("SELECT id, number, type FROM rooms ORDER BY number") if r[0] not in busy)
    now = int(time.time() * 1000)
    con.execute("""INSERT INTO bookings(ref, user_id, room_id, room_number, room_type, start_date, end_date, guests, guest_name, guest_phone, guest_email, guest_nationality, note, status, total, paid, created_at, paid_at, checkin_at)
      VALUES (?, NULL, ?, ?, ?, ?, ?, 2, 'Marco Bellini', '+39 333 123 4567', 'marco@exemple.it', 'Italienne', '', 'en_cours', 300, 300, ?, ?, ?)""",
                ("ALC-T" + uniq(), room[0], room[1], room[2], str(t - timedelta(days=3)), str(t - timedelta(days=1)), now - 4 * 864e5, now - 4 * 864e5, now - 3 * 864e5))
    con.commit()
    con.close()
    return room[1]


# ------------------------------------------------------------------ scénarios
@scenario("Connexion : erreur générique, comptes de démonstration, déconnexion")
def t_login(env):
    pg = env.page()
    pg.goto(env.base + "/app")
    expect(pg).to_have_url(re.compile("#/connexion"))
    pg.fill("#loginF [name=email]", "client@alcove.tn")
    pg.fill("#loginF [name=password]", "mauvais-mot2passe")
    pg.click("#loginF button[type=submit]")
    expect(pg.locator("#loginErr")).to_have_text("E-mail ou mot de passe incorrect.")
    tap(env, pg.locator('[data-demo="direction@alcove.tn"]'))
    pg.click("#loginF button[type=submit]")
    expect(pg.locator("#meRole")).to_have_text("Directeur")
    expect(pg).to_have_url(re.compile("#/tableau"))
    tap(env, pg.locator("#meBtn"))
    tap(env, pg.locator("#logout"))
    expect(pg.locator("#loginF")).to_be_visible()
    assert api(pg, "GET", "/stats")["status"] == 401


@scenario("Client : inscription, portes dorées / bleues, porte occupée refusée avec message")
def t_client_doors(env):
    pg = env.page()
    pg.goto(env.base + "/app#/connexion")
    tap(env, pg.locator(".tabs [data-t=register]"))
    email = f"client.{env.fmt}.{uniq()}@exemple.tn"
    pg.fill("#regF [name=name]", "Amel Jaziri")
    pg.fill("#regF [name=email]", email)
    pg.fill("#regF [name=phone]", "+216 98 765 432")
    pg.fill("#regF [name=password]", "court")
    pg.click("#regF button[type=submit]")
    expect(pg.locator("#regErr")).to_contain_text("10 caractères")
    pg.fill("#regF [name=password]", "Jasmin2026plage")
    pg.click("#regF button[type=submit]")
    expect(pg.locator("#meRole")).to_have_text("Client")
    SHARED[env.fmt] = {"email": email, "password": "Jasmin2026plage"}
    expect(pg.locator(".door").first).to_be_visible()
    # légende à deux couleurs pour le client
    expect(pg.locator(".legend .l-free")).to_be_visible()
    expect(pg.locator(".legend .l-busy")).to_be_visible()
    assert pg.locator(".legend .l-late").count() == 0
    free, busy = pg.locator(".door.free").count(), pg.locator(".door.busy").count()
    assert free > 0 and busy > 0
    assert int(pg.locator("#cFree").text_content()) == free
    # chaque étage sur sa propre ligne, numéros sur les portes
    assert pg.locator(".floorrow").count() >= 4
    first_num = pg.locator(".door .num").first.text_content()
    assert re.fullmatch(r"\d{3}", first_num)
    door = pg.locator(".door.busy").first
    tap(env, door)
    expect(pg.locator("#toasts .toast.bad").last).to_contain_text("séjourne déjà")
    expect(pg.locator("#modal")).to_be_hidden()


def plan_cost(cat, typ, plan, guests):
    return cat["types"][typ]["price"] + sum(cat["meals"][m]["price"] for m in plan) * guests + cat["tax"] * guests


@scenario("Client : visite photoréaliste 360°, 8 formules, repas différents chaque jour, total exact, réservation")
def t_client_book(env):
    pg = env.page()
    info = SHARED[env.fmt]
    login(pg, env.base, info["email"], info["password"])
    cat = api(pg, "GET", "/catalog")["data"]
    start = (date.today() + timedelta(days=20 if env.mobile else 12)).isoformat()
    pg.fill("#hStart", start)
    pg.locator("#hStart").dispatch_event("change")
    tap(env, pg.locator("#nPlus"))  # 3 nuits
    expect(pg.locator("#nOut")).to_have_text("3 nuits")
    pg.wait_for_timeout(400)
    door = pg.locator(".door.free").first
    num = door.get_attribute("data-num")
    tap(env, door)
    expect(pg.locator("#modal")).to_be_visible()
    expect(pg.locator("#t3d canvas")).to_be_visible(timeout=15000)
    expect(pg.locator("#tHud .chip").first).to_be_visible(timeout=15000)
    assert pg.locator("#tHud [data-v]").count() == 3
    # panorama photoréaliste chargé (image 360° servie par le serveur)
    pg.wait_for_function("() => performance.getEntriesByType('resource').some(r => /img\\/chambres\\/.+-entree\\.jpg/.test(r.name))", timeout=15000)
    # le rendu 3D n'est pas vide
    canvas_ok = pg.evaluate("""() => { const c = document.querySelector('#t3d canvas'); return c && c.width > 100 && c.height > 100; }""")
    assert canvas_ok
    tap(env, pg.locator("#tHud .chip").nth(2))
    assert pg.locator("#plansAll .plan").count() == 8
    typ = next(k for k, v in cat["types"].items() if pg.locator("#modalTitle").text_content().endswith(v["name"]))
    pg.select_option("#bGuests", "2")
    tap(env, pg.locator('#plansAll .plan[data-p="BD"]'))
    expect(pg.locator('#plansAll .plan[data-p="BD"]')).to_have_attribute("aria-pressed", "true")
    pg.select_option('#days select[data-i="0"]', "")
    pg.select_option('#days select[data-i="2"]', "BLD")
    plans = ["", "BD", "BLD"]
    expected = sum(plan_cost(cat, typ, p, 2) for p in plans)
    total_txt = pg.locator("#sum .tot strong").text_content()
    assert int(re.sub(r"[^\d]", "", total_txt.split(",")[0])) == int(expected), (total_txt, expected)
    pg.fill("#bookF [name=nationality]", "Tunisienne")
    tap(env, pg.locator("#bookBtn"))
    expect(pg.locator("#modal .tour__side h2")).to_have_text(re.compile(r"^ALC-"))
    ref = pg.locator("#modal .tour__side h2").text_content()
    info.update(ref=ref, room=num, total=expected)
    tap(env, pg.locator("#toStay"))
    expect(pg.locator(".stay").first).to_be_visible()
    expect(pg.locator(".stay", has_text=ref).locator(".badge").first).to_have_text("À régler")
    assert pg.locator(".stay", has_text=ref).locator(".voucher").count() == 0
    expect(pg.locator(".stay", has_text=ref)).to_contain_text("Vos QR codes seront créés dès le paiement")


@scenario("Réception : encaissement — le client est notifié et ses QR codes apparaissent en direct")
def t_pay_live(env):
    info = SHARED[env.fmt]
    cl = env.page()
    login(cl, env.base, info["email"], info["password"])
    nav(cl, env, "sejour")
    expect(cl.locator(".stay", has_text=info["ref"])).to_be_visible()
    rc = env.page()
    login(rc, env.base, "reception@alcove.tn")
    nav(rc, env, "paiements")
    rc.wait_for_function("() => { const b = document.getElementById('payBadge'); return b && !b.hidden && Number(b.textContent) > 0; }")
    row = rc.locator(".item", has_text=info["ref"])
    expect(row).to_be_visible()
    tap(env, row.locator("[data-pb]"))
    tap(env, rc.locator("#modal [data-yes]"))
    expect(toast(rc)).to_contain_text("Paiement encaissé")
    expect(rc.locator(".item", has_text=info["ref"])).to_have_count(0)
    # côté client, sans recharger
    stay = cl.locator(".stay", has_text=info["ref"])
    expect(stay.locator(".badge").first).to_have_text("Confirmé", timeout=8000)
    expect(cl.locator("#bellN")).to_be_visible()
    codes = stay.locator(".voucher .code")
    expect(codes.first).to_be_visible()
    n = codes.count()
    assert n == 5, n  # jour 1 sans repas, jour 2 : 2 repas, jour 3 : 3 repas
    texts = codes.all_text_contents()
    assert len(set(texts)) == n and all(len(t) == 30 for t in texts)
    assert all(re.search(r"[A-Z]", t) and re.search(r"[a-z]", t) and re.search(r"\d", t) and re.search(r"[^A-Za-z0-9]", t) for t in texts)


@scenario("Restaurant : code valide (vert) supprimé chez le client, réutilisation et faux code (rouge)")
def t_scan(env):
    cl = env.page()
    login(cl, env.base, "client@alcove.tn")
    nav(cl, env, "sejour")
    card = cl.locator(".voucher").first
    expect(card).to_be_visible()
    vid = card.get_attribute("data-id")
    code = card.locator(".code").text_content()
    g = env.page()
    login(g, env.base, "restaurant@alcove.tn")
    expect(g).to_have_url(re.compile("#/scanner"))
    assert g.locator("#nav a").count() == 1
    g.fill("#manF [name=code]", code)
    tap(env, g.locator("#manF button"))
    expect(g.locator("#flash.ok")).to_be_visible()
    expect(g.locator("#flash h2")).to_have_text("Valide")
    expect(g.locator("#flash")).to_contain_text("chambre 204")
    # le client voit le message et le code disparaît automatiquement
    expect(cl.locator("#flash.ok")).to_be_visible(timeout=8000)
    expect(cl.locator("#flash")).to_contain_text("Bon appétit")
    expect(cl.locator(f'.voucher[data-id="{vid}"]')).to_have_count(0, timeout=8000)
    g.locator("#flash").click()
    g.wait_for_timeout(2300)
    g.fill("#manF [name=code]", code)
    tap(env, g.locator("#manF button"))
    expect(g.locator("#flash.bad")).to_be_visible()
    expect(g.locator("#flash")).to_contain_text("Déjà utilisé")
    g.locator("#flash").click()
    g.wait_for_timeout(2300)
    g.fill("#manF [name=code]", "AbCdEfGh23#$%&*+-=?@^_~JkMnPqR")
    tap(env, g.locator("#manF button"))
    expect(g.locator("#flash.bad")).to_be_visible()
    expect(g.locator("#flash")).to_contain_text("Code inconnu")
    expect(g.locator("#slog li").first).to_contain_text("Code inconnu")


@scenario("Restaurant : lecture du QR code par photo (comme un appareil photo)")
def t_scan_photo(env):
    cl = env.page()
    login(cl, env.base, "client@alcove.tn")
    nav(cl, env, "sejour")
    card = cl.locator(".voucher").first
    expect(card).to_be_visible()
    shot = Path(tempfile.gettempdir()) / f"qr_{env.fmt}.png"
    card.locator(".qr").screenshot(path=str(shot))
    g = env.page()
    login(g, env.base, "restaurant@alcove.tn")
    g.set_input_files("#photoIn", str(shot))
    expect(g.locator("#flash.ok")).to_be_visible(timeout=8000)
    expect(cl.locator("#flash.ok")).to_be_visible(timeout=8000)


@scenario("Client : repas en plus et prolongation — rien n'est pris en compte avant paiement")
def t_requests(env):
    info = SHARED[env.fmt]
    cl = env.page()
    login(cl, env.base, info["email"], info["password"])
    nav(cl, env, "sejour")
    stay = cl.locator(".stay", has_text=info["ref"])
    before = stay.locator(".voucher").count()
    tap(env, stay.locator("[data-addmeal]"))
    tap(env, cl.locator('#mMeals [data-m="L"]'))
    expect(cl.locator("#mTot")).not_to_have_text("0 €")
    tap(env, cl.locator("#mOk"))
    expect(toast(cl)).to_contain_text("réglez-la à la réception")
    expect(stay.locator(".req", has_text="Repas en plus")).to_contain_text("En attente de paiement")
    assert stay.locator(".voucher").count() == before
    tap(env, stay.locator("[data-extend]"))
    tap(env, cl.locator("#ePlus"))
    cl.select_option('#eDays select[data-i="1"]', "BLD")
    tap(env, cl.locator("#eOk"))
    expect(stay.locator(".req", has_text="Prolongation")).to_contain_text("En attente de paiement")
    expect(stay).to_contain_text("n'est pas prise en compte")
    end_before = stay.locator(".daylist li").count()
    # la réception encaisse uniquement le repas
    rc = env.page()
    login(rc, env.base, "reception@alcove.tn")
    nav(rc, env, "paiements")
    item = rc.locator("#pR .item", has_text="Repas en plus").filter(has_text=info["room"])
    tap(env, item.locator("[data-pr]").first)
    tap(env, rc.locator("#modal [data-yes]"))
    expect(toast(rc)).to_contain_text("Paiement encaissé")
    expect(stay.locator(".req", has_text="Repas en plus")).to_contain_text("Réglée", timeout=8000)
    expect(stay.locator(".voucher")).to_have_count(before + 2)  # déjeuner + dîner (dîner proposé par défaut)
    assert stay.locator(".daylist li").count() == end_before  # prolongation non payée : séjour inchangé


@scenario("Réception : porte rouge (clé non rendue), fiche du client, clé rendue → porte dorée")
def t_overdue(env):
    num = overdue_booking(env)
    rc = env.page()
    login(rc, env.base, "reception@alcove.tn")
    expect(rc.locator(".legend .l-late")).to_be_visible()
    door = rc.locator(f'.door[data-num="{num}"]')
    expect(door).to_have_class(re.compile(r"\blate\b"))
    tap(env, door)
    dr = rc.locator("#drawer")
    expect(dr).to_contain_text("Marco Bellini")
    expect(dr).to_contain_text("+39 333 123 4567")
    expect(dr).to_contain_text("Italienne")
    expect(dr.locator(".alert--bad")).to_contain_text("clé n'a pas été rendue")
    tap(env, dr.locator('[data-a="checkout"]'))
    tap(env, rc.locator("#modal [data-yes]"))
    expect(toast(rc)).to_contain_text("Départ enregistré")
    expect(rc.locator(f'.door[data-num="{num}"]')).to_have_class(re.compile(r"\bfree\b"))
    # une porte bleue affiche aussi les données du client
    blue = rc.locator(".door.busy").first
    tap(env, blue)
    expect(dr.locator(".dl")).to_contain_text("Téléphone")


@scenario("Gestion des chambres : ajouter un étage, supprimer une chambre, chambre occupée protégée")
def t_rooms(env):
    rc = env.page()
    login(rc, env.base, "reception@alcove.tn")
    nav(rc, env, "gestion")
    floor = "8" if not env.mobile else "9"
    tap(env, rc.locator('.seg [data-mode="floor"]'))
    rc.fill("#addF [name=floor]", floor)
    rc.fill("#addF [name=count]", "5")
    rc.select_option("#addF [name=type]", "suite")
    tap(env, rc.locator("#addF button[type=submit]"))
    expect(toast(rc)).to_contain_text(f"{floor}01, {floor}02, {floor}03, {floor}04, {floor}05")
    expect(toast(rc)).to_contain_text("en préparation")
    fl = rc.locator(".fl", has_text=f"{floor}e étage")
    expect(fl.locator(".rm")).to_have_count(5)
    expect(fl.locator(".badge")).to_contain_text("5 en préparation")
    # le client ne voit pas encore ces chambres
    cl = env.page()
    login(cl, env.base, "client@alcove.tn")
    assert cl.locator(f'.door[data-num="{floor}01"]').count() == 0
    # ouverture de l'étage aux clients
    rc.wait_for_timeout(500)
    tap(env, fl.locator("[data-floorvis]"))
    tap(env, rc.locator("#modal [data-yes]"))
    expect(toast(rc)).to_contain_text("ouvert aux clients")
    cl.reload()
    expect(cl.locator(f'.door[data-num="{floor}01"]')).to_be_visible()
    rc.wait_for_timeout(700)  # laisse passer le rafraîchissement en direct
    rm = rc.locator(".rm", has_text=f"{floor}05")
    tap(env, rm.locator("[data-del]"))
    tap(env, rc.locator("#modal [data-yes]"))
    expect(toast(rc)).to_contain_text(f"Chambre {floor}05 supprimée")
    expect(rc.locator(".fl", has_text=f"{floor}e étage").locator(".rm")).to_have_count(4)
    rc.select_option(f'.rm:has-text("{floor}01") select', "penthouse")
    expect(toast(rc)).to_contain_text("Catégorie mise à jour")
    busy = rc.locator(".rm", has_text="Occupée").first
    expect(busy.locator("[data-del]")).to_be_disabled()
    nav(rc, env, "hotel")
    expect(rc.locator(f'.door[data-num="{floor}01"]')).to_be_visible()


@scenario("Comptes : le responsable ne touche pas au directeur, crée, modifie et supprime un compte")
def t_users(env):
    rc = env.page()
    login(rc, env.base, "reception@alcove.tn")
    nav(rc, env, "comptes")
    row = rc.locator("#ub tr", has_text="direction@alcove.tn")
    expect(row.locator("select")).to_have_count(0)
    expect(row.locator("[data-deluser]")).to_have_count(0)
    tap(env, rc.locator("#newU"))
    opts = rc.locator("#nuF [name=role] option").all_text_contents()
    assert "Directeur" not in opts, opts
    mail = f"garde.{env.fmt}.{uniq()}@alcove.tn"
    rc.fill("#nuF [name=name]", "Nizar Sassi")
    rc.fill("#nuF [name=email]", mail)
    rc.fill("#nuF [name=phone]", "+216 71 222 333")
    rc.select_option("#nuF [name=role]", "gardien")
    tap(env, rc.locator("#nuF button[type=submit]"))
    expect(toast(rc)).to_contain_text("Compte créé")
    rc.wait_for_timeout(500)
    row = rc.locator("#ub tr", has_text=mail)
    expect(row).to_be_visible()
    row.locator("select").select_option("responsable")
    tap(env, rc.locator("#modal [data-yes]"))
    expect(toast(rc)).to_contain_text("Rôle modifié")
    tap(env, rc.locator("#ub tr", has_text=mail).locator("[data-deluser]"))
    tap(env, rc.locator("#modal [data-yes]"))
    expect(rc.locator("#ub tr", has_text=mail)).to_have_count(0)


@scenario("Directeur : tableau de bord, tarifs appliqués aux clients, journal")
def t_director(env):
    d = env.page()
    login(d, env.base, "direction@alcove.tn")
    expect(d.locator(".kpi")).to_have_count(4)
    expect(d.locator(".chart rect.bar-r")).to_have_count(14)
    nav(d, env, "tarifs")
    d.fill("#setF [name=p_classique]", "155")
    tap(env, d.locator("#setF button[type=submit]"))
    expect(toast(d)).to_contain_text("Tarifs enregistrés")
    assert api(d, "GET", "/catalog")["data"]["types"]["classique"]["price"] == 155
    d.fill("#setF [name=p_classique]", "140")
    tap(env, d.locator("#setF button[type=submit]"))
    expect(toast(d)).to_contain_text("Tarifs enregistrés")
    nav(d, env, "journal")
    expect(d.locator("#jA li").first).to_be_visible()
    expect(d.locator("#jA")).to_contain_text("tarifs modifiés")
    expect(d.locator("#jS li").first).to_be_visible()


@scenario("Accès : chaque rôle ne voit que ses écrans (redirection et refus de l'API)")
def t_access(env):
    c = env.page()
    login(c, env.base, "client@alcove.tn")
    assert set(c.locator("#nav a").all_text_contents()) == {"Réserver", "Mon séjour"}
    nav(c, env, "comptes")
    expect(c).to_have_url(re.compile("#/hotel"))
    assert api(c, "GET", "/users")["status"] == 403
    assert api(c, "POST", "/scan", {"code": "x"})["status"] == 403
    g = env.page()
    login(g, env.base, "restaurant@alcove.tn")
    assert g.locator("#nav a").all_text_contents() == ["Scanner"]
    nav(g, env, "paiements")
    expect(g).to_have_url(re.compile("#/scanner"))
    assert api(g, "GET", "/rooms")["status"] == 403


@scenario("Sécurité : un nom piégé (HTML) s'affiche comme du texte")
def t_xss(env):
    pg = env.page()
    fired = []
    pg.on("dialog", lambda d: (fired.append(1), d.dismiss()))
    pg.goto(env.base + "/app#/connexion")
    tap(env, pg.locator(".tabs [data-t=register]"))
    pg.fill("#regF [name=name]", '<img src=x onerror="alert(1)">Ali')
    pg.fill("#regF [name=email]", f"xss.{env.fmt}.{uniq()}@exemple.tn")
    pg.fill("#regF [name=phone]", "+216 20 202 202")
    pg.fill("#regF [name=password]", "Securite2026ok")
    pg.click("#regF button[type=submit]")
    expect(pg.locator("#meRole")).to_have_text("Client")
    if not env.mobile:
        expect(pg.locator("#meName")).to_have_text('<img src=x onerror="alert(1)">Ali')
    assert pg.locator("#bar img").count() == 0
    assert not fired


@scenario("Accessibilité : langue, lien d'évitement, champs étiquetés, boutons nommés")
def t_a11y(env):
    pg = env.page()
    login(pg, env.base, "reception@alcove.tn")
    assert pg.locator("html").get_attribute("lang") == "fr"
    assert pg.locator(".skip").count() == 1
    unnamed = pg.evaluate("""[...document.querySelectorAll('button')].filter(b => b.offsetParent && !(b.getAttribute('aria-label') || b.textContent.trim())).length""")
    assert unnamed == 0, unnamed
    assert pg.locator(".door[aria-label]").count() == pg.locator(".door").count()
    nav(pg, env, "gestion")
    unl = pg.evaluate("""[...document.querySelectorAll('input:not([type=hidden]), select')].filter(i => i.offsetParent && !i.closest('label') && !i.getAttribute('aria-label')).length""")
    assert unl == 0, unl


# ------------------------------------------------------------------ lancement
def run():
    tmp = Path(tempfile.mkdtemp(prefix="alcove-e2e-"))
    db = tmp / "test.db"
    port = free_port()
    env_vars = {**os.environ, "PORT": str(port), "HTTPS": "0", "DB_FILE": str(db), "LOGIN_MAX": "5000", "IP_MAX": "50000", "REGISTER_MAX": "5000", "TZ": "Africa/Tunis"}
    srv = subprocess.Popen(["node", "--disable-warning=ExperimentalWarning", "server.js"], cwd=ROOT, env=env_vars, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    for _ in range(100):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
            break
        except OSError:
            time.sleep(0.1)
    results, t0 = [], time.time()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            # horaires du restaurant non bloquants pendant les tests (le contrôle est testé côté API)
            ctx = browser.new_context()
            pg = ctx.new_page()
            login(pg, base, "direction@alcove.tn")
            assert api(pg, "PUT", "/settings", {"strictHours": False})["status"] == 200
            ctx.close()
            # repas supplémentaires réglés pour le compte client de démonstration (codes valables aujourd'hui)
            ctx = browser.new_context()
            pg = ctx.new_page()
            login(pg, base, "client@alcove.tn")
            bid = api(pg, "GET", "/bookings/mine")["data"][0]["id"]
            rids = [api(pg, "POST", f"/bookings/{bid}/requests", {"kind": "repas", "date": date.today().isoformat(), "meals": ["B", "L", "D"], "guests": 2})["data"]["id"] for _ in range(2)]
            ctx.close()
            ctx = browser.new_context()
            pg = ctx.new_page()
            login(pg, base, "reception@alcove.tn")
            for rid in rids:
                assert api(pg, "POST", f"/requests/{rid}/pay")["status"] == 200
            ctx.close()
            for fmt in FORMATS:
                for title, fn in SCENARIOS:
                    env = Env(browser, base, fmt, str(db))
                    ok, msg = True, ""
                    try:
                        fn(env)
                        assert not env.errors, f"erreurs console : {env.errors}"
                        for pg in env.pages:
                            w = pg.evaluate("document.documentElement.scrollWidth")
                            assert w <= FORMATS[fmt]["viewport"]["width"], f"débordement horizontal ({w}px)"
                    except Exception as e:  # noqa: BLE001
                        ok, msg = False, " | ".join(l.strip() for l in str(e).splitlines()[:6])[:500]
                    env.close()
                    results.append((fmt, title, ok, msg))
                    print(("OK   " if ok else "ÉCHEC") + f" [{fmt}] {title}" + ("" if ok else f"\n       → {msg}"), flush=True)
            browser.close()
    finally:
        srv.terminate()
        srv.wait(5)
        shutil.rmtree(tmp, ignore_errors=True)
    passed = sum(r[2] for r in results)
    dur = round(time.time() - t0)
    api_summary = ""
    try:
        out = subprocess.run(["node", "--disable-warning=ExperimentalWarning", "--test", "tests/api.test.js"], cwd=ROOT, capture_output=True, text=True, timeout=300).stdout
        m_pass = re.search(r"# pass (\d+)", out)
        m_fail = re.search(r"# fail (\d+)", out)
        names = re.findall(r"^(ok|not ok) \d+ - (.+)$", out, re.M)
        api_summary = "\n".join([f"## Tests de l'API et de la sécurité (`npm test`) : {m_pass.group(1)}/{int(m_pass.group(1)) + int(m_fail.group(1))} réussis", "", "| Test | Résultat |", "|---|---|"] + [f"| {n} | {'✅' if s == 'ok' else '❌'} |" for s, n in names])
    except Exception:  # noqa: BLE001
        pass
    lines = [
        "# Résultats des tests — Alcôve", "",
        f"- Date : {datetime.now():%Y-%m-%d %H:%M}",
        "- Serveur réel (Node.js + SQLite) démarré sur une base de test temporaire",
        "- Outil : Playwright (Chromium) — desktop 1440×900 et mobile 390×844 (tactile)",
        "- Contrôles ajoutés à chaque test : aucune erreur console, aucun débordement horizontal", "",
        f"## Parcours dans le navigateur (`python tests/test_e2e.py`) : {passed}/{len(results)} réussis ({dur} s)", "",
        "| Format | Scénario | Résultat |", "|---|---|---|",
    ] + [f"| {f} | {t} | {'✅' if ok else '❌ ' + m} |" for f, t, ok, m in results] + ["", api_summary]
    (ROOT / "tests" / "RESULTATS.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"\n{passed}/{len(results)} réussis en {dur} s")
    return passed == len(results)


if __name__ == "__main__":
    sys.exit(0 if run() else 1)
