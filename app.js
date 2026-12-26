// ==================================================================
// Installationsintyg-portal — app.js
// ==================================================================

// Kommer användaren från en återställningslänk? Läs innan klienten tar bort det ur adressen.
let passwordRecovery = /type=recovery/.test(location.hash + location.search);
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const PHOTO_BUCKET = "certificate-photos";

// ---------- Fotokategorier (styr sektion 9 i blanketten) ----------
const PHOTO_CATEGORIES = [
  { group: "Före nedgrävning — tankinspektion", items: [
    { key: "tank_hel_uppifran", label: "Hel tank uppifrån" },
    { key: "tank_mantel_sidor", label: "Tankens mantel och sidor" },
    { key: "tank_ror_anslutningar", label: "Röranslutningar och genomföringar" },
    { key: "tank_lock_luckor", label: "Lock och luckor" },
    { key: "tank_transportskador", label: "Eventuella transportskador" },
  ]},
  { group: "Under grävning — markförhållanden", items: [
    { key: "schakt_botten", label: "Schaktbotten innan bäddmaterial" },
    { key: "grundvatten_synlig", label: "Grundvattennivå om synlig" },
    { key: "jordprofil_schaktvagg", label: "Jordprofil i schaktvägg" },
  ]},
  { group: "Tankinstallation", items: [
    { key: "tank_placering_schakt", label: "Tank placerad i schakt, vy uppifrån" },
    { key: "forankring_detalj", label: "Förankring i detalj" },
    { key: "tillopp_anslutning", label: "Tilloppsledningens anslutning till tank" },
    { key: "franlopp_nivaskillnad", label: "Frånloppsanslutning och nivåskillnad" },
    { key: "geotextil_skyddsmatta", label: "Geotextil/skyddsmatta runt tank" },
  ]},
  { group: "Bädduppbyggnad — ett foto per lager", items: [
    { key: "dranering_lager", label: "Dräneringslager (makadam)" },
    { key: "materialskiljande_skikt", label: "Materialskiljande skikt (geotextil)" },
    { key: "infiltration_markbadd_lager", label: "Infiltrations-/markbäddslager" },
    { key: "spridningsledningar", label: "Spridningsledningar/perkolationsrör" },
    { key: "spridningslager_ovanpa", label: "Spridningslager ovanpå rören" },
    { key: "oversta_lagret_frost", label: "Översta lagret / frostbrytande material" },
    { key: "badd_matt_tumstock", label: "Bäddens totala mått med tumstock" },
    { key: "utslappsbadd_foto", label: "Utsläppsbädd innan övertäckning" },
  ]},
  { group: "Styrskåp och elutrustning", items: [
    { key: "styrskap_placering", label: "Styrskåpets placering" },
    { key: "styrskap_innanmate", label: "Innanmäte styrskåp" },
    { key: "pumppaket_foto", label: "Pumppaket" },
    { key: "larmutrustning", label: "Larmutrustning" },
  ]},
  { group: "Kommunens kontrollpunkter", items: [
    { key: "oversikt_hus", label: "Översiktsbild: anläggningens läge i förhållande till huset" },
    { key: "slamavskiljare_tror", label: "Slamavskiljare med T-rör / utlopp" },
    { key: "tathetskontroll_checklista", label: "Ägarens täthetskontroll av befintlig slamavskiljare (frivilligt: fota checklistan)" },
    { key: "fordelningsbrunn_foto", label: "Fördelningsbrunn" },
    { key: "fosforrening_foto", label: "Fosforrening" },
    { key: "grundvattenror_foto", label: "Grundvattenrör" },
    { key: "utslappspunkt_foto", label: "Utsläppspunkt" },
  ]},
  { group: "Avslutad installation", items: [
    { key: "overtackt_anlaggning", label: "Övertäckt anläggning" },
    { key: "besiktningsluckor", label: "Besiktnings- och serviceluckor" },
    { key: "ventilationsror", label: "Ventilationsrör ovan tak" },
    { key: "skyltning", label: "Skyltning/markering av läge" },
  ]},
];

// ---------- Global state ----------
let currentUser = null;
let currentProfile = null;
let currentOrgFilter = null;
let currentCertificate = null;   // { id, client_id, org_id, form_data, signature_data, status }
let currentPhotos = [];          // synkade certificate_photos-rader
let currentPendingPhotos = [];   // ej synkade foton (IndexedDB) för öppet intyg
let sigDirty = false;

// ==================================================================
// BOOT
// ==================================================================

window.addEventListener("DOMContentLoaded", init);

async function init() {
  buildPhotoGrid();
  wireSignaturePad();
  wireStaticButtons();
  registerServiceWorker();

  window.addEventListener("online", () => { updateSyncBadge(); if (currentProfile) syncPending(); });
  window.addEventListener("offline", updateSyncBadge);
  setInterval(() => { if (navigator.onLine && currentProfile) syncPending(); }, 60000);

  setInterval(autospara, 3000);
  window.addEventListener("pagehide", autospara);
  document.addEventListener("visibilitychange", () => { if (document.hidden) autospara(); });

  await updateSyncBadge();

  const { data: { session } } = await sb.auth.getSession();
  if (passwordRecovery && session) {
    showNewPasswordForm();
  } else if (session) {
    await loadSessionAndRoute();
  } else {
    showView("auth");
  }

  sb.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") { passwordRecovery = true; showNewPasswordForm(); return; }
    if (event === "SIGNED_OUT") {
      currentUser = null;
      currentProfile = null;
      showView("auth");
    }
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  // Fanns en äldre version redan? Då betyder ett byte att en uppdatering har installerats.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) showUpdateBanner();
  });
  navigator.serviceWorker.register("service-worker.js")
    .then((reg) => reg.update().catch(() => {}))
    .catch((e) => {
      console.warn("Service worker kunde inte registreras:", e.message);
    });
}

// Laddar inte om automatiskt, så att ingen tappar det de håller på att fylla i
function showUpdateBanner() {
  if (document.getElementById("updateBanner")) return;
  const bar = document.createElement("button");
  bar.id = "updateBanner";
  bar.type = "button";
  bar.className = "update-banner";
  bar.textContent = "Ny version finns – spara ditt intyg och tryck här för att ladda om";
  bar.onclick = () => location.reload();
  document.body.appendChild(bar);
}

async function loadSessionAndRoute() {
  const { data: { user } } = await sb.auth.getUser();
  currentUser = user;

  const { data: profile, error } = await sb
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error) console.error(error);

  if (!profile) {
    // Profilen syns inte om firman är avstängd
    const { data: disabled } = await sb.rpc("my_org_disabled");
    if (disabled) { currentProfile = null; showView("disabled"); document.getElementById("topbarUser").classList.remove("hidden"); return; }
    showView("auth");
    switchAuthTab("org");
    document.getElementById("authError").classList.add("hidden");
    document.getElementById("orgSetupBlock").classList.remove("hidden");
    document.getElementById("loginSignupBlock").classList.add("hidden");
    return;
  }

  currentProfile = profile;
  if (profile.is_global_admin && !profile.org_id) { await goToAdmin(); return; }
  if (navigator.onLine) syncPending();
  await goToDashboard();
}

// ==================================================================
// AUTH
// ==================================================================

function wireStaticButtons() {
  document.getElementById("tabLogin").onclick = () => switchAuthTab("login");
  document.getElementById("tabSignup").onclick = () => switchAuthTab("signup");

  document.getElementById("loginForm").onsubmit = onLogin;
  document.getElementById("btnForgot").onclick = () => {
    document.getElementById("forgotEmail").value = document.getElementById("loginEmail").value;
    showAuthForm("forgotForm");
  };
  document.getElementById("btnForgotBack").onclick = () => switchAuthTab("login");
  document.getElementById("forgotForm").onsubmit = onForgot;
  document.getElementById("newPasswordForm").onsubmit = onNewPassword;
  document.getElementById("signupForm").onsubmit = onSignup;
  document.getElementById("createOrgForm").onsubmit = onCreateOrg;
  document.getElementById("joinOrgForm").onsubmit = onJoinOrg;

  const acceptBox = document.getElementById("orgAcceptTerms");
  acceptBox.onchange = () => {
    document.getElementById("btnCreateOrg").disabled = !acceptBox.checked;
  };

  document.getElementById("orgChoiceCreate").onclick = () => showOrgChoice("create");
  document.getElementById("orgChoiceJoin").onclick = () => showOrgChoice("join");

  document.getElementById("btnLogout").onclick = onLogout;
  document.getElementById("btnMyOrg").onclick = openOrgView;
  document.getElementById("btnAdmin").onclick = goToAdmin;
  document.getElementById("btnAdminAllCerts").onclick = goToDashboard;
  document.getElementById("btnOrgBack").onclick = goToDashboard;
  document.getElementById("btnCopyInvite").onclick = copyInvite;
  document.getElementById("btnShareInvite").onclick = shareInvite;
  document.getElementById("btnNewInviteCode").onclick = regenerateInviteCode;
  document.getElementById("btnSaveOrgDetails").onclick = saveOrgDetails;
  document.getElementById("btnSaveMyDetails").onclick = saveMyDetails;
  document.getElementById("btnNewCertificate").onclick = () => openEditor(null, null);
  document.getElementById("btnBackToDash").onclick = goToDashboard;
  document.getElementById("btnSaveCertificate").onclick = () => saveCertificate(false);
  document.getElementById("btnMarkDone").onclick = () => { if (validateBeforeDone()) saveCertificate(true); };
  document.getElementById("btnPrint").onclick = printWithFileName;
  document.getElementById("beslutFile").onchange = (e) => handleBeslutUpload(e.target);
  document.getElementById("btnCreatePdf").onclick = onCreatePdf;
  wireAnlaggning();
  wireBaddOchGv();
  wireTypMark();
  document.getElementById("beslutView").onclick = openSavedBeslut;
  document.querySelector(".sig-reset").addEventListener("click", () => { sigCleared = true; resetGeneratedPdf(); });
  // Röd markering försvinner när fältet fylls i
  document.getElementById("certForm").addEventListener("input", (e) => {
    const g = e.target.closest(".missing"); if (g) g.classList.remove("missing");
  });
  document.getElementById("certForm").addEventListener("change", (e) => {
    const g = e.target.closest(".missing"); if (g) g.classList.remove("missing");
  });
  document.getElementById("btnSharePdf").onclick = onSharePdf;
  // En redan skapad PDF blir inaktuell så fort något i formuläret ändras
  document.getElementById("certForm").addEventListener("input", () => resetGeneratedPdf());
  document.getElementById("certForm").addEventListener("change", () => resetGeneratedPdf());
  document.getElementById("btnMailKommun").onclick = (e) => {
    updateKommunMail(); // bygg mejlet på nytt så att senaste ändringar i formuläret följer med
    if (e.currentTarget.classList.contains("disabled")) {
      e.preventDefault();
      alert("Fyll i ärendenummer, beslutsnummer och kommunens e-post först.");
    }
  };
  document.getElementById("btnDeleteCertificate").onclick = onDeleteCertificate;
  document.getElementById("btnRattelse").onclick = onSkapaRattelse;
  document.getElementById("btnKontrollera").onclick = onKontrolleraIntyg;
  document.getElementById("btnSyncNow").onclick = syncPending;
  document.getElementById("btnGpsCapture").onclick = captureGPS;

  const orgFilterSelect = document.getElementById("orgFilterSelect");
  if (orgFilterSelect) {
    orgFilterSelect.onchange = (e) => {
      currentOrgFilter = e.target.value || null;
      loadCertificates();
    };
  }
}

function switchAuthTab(tab) {
  document.getElementById("tabLogin").classList.toggle("active", tab === "login");
  document.getElementById("tabSignup").classList.toggle("active", tab === "signup");
  document.getElementById("loginForm").classList.toggle("hidden", tab !== "login");
  document.getElementById("signupForm").classList.toggle("hidden", tab !== "signup");
  document.getElementById("forgotForm").classList.add("hidden");
  document.getElementById("newPasswordForm").classList.add("hidden");
  document.querySelector(".auth-tabs").classList.remove("hidden");
  document.getElementById("orgSetupBlock").classList.add("hidden");
  document.getElementById("loginSignupBlock").classList.remove("hidden");
}

function showOrgChoice(which) {
  document.getElementById("createOrgForm").classList.toggle("hidden", which !== "create");
  document.getElementById("joinOrgForm").classList.toggle("hidden", which !== "join");
}

function showAuthError(msg) {
  const el = document.getElementById("authError");
  el.textContent = msg;
  el.classList.remove("hidden");
}

function showAuthForm(id) {
  ["loginForm", "signupForm", "forgotForm", "newPasswordForm"].forEach(f =>
    document.getElementById(f).classList.toggle("hidden", f !== id));
  document.querySelector(".auth-tabs").classList.toggle("hidden", id === "forgotForm" || id === "newPasswordForm");
  document.getElementById("authError").classList.add("hidden");
}

function showNewPasswordForm() {
  showView("auth");
  document.getElementById("orgSetupBlock").classList.add("hidden");
  document.getElementById("loginSignupBlock").classList.remove("hidden");
  showAuthForm("newPasswordForm");
}

async function onForgot(e) {
  e.preventDefault();
  const email = document.getElementById("forgotEmail").value.trim();
  const status = document.getElementById("forgotStatus");
  status.textContent = "Skickar…";
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) { status.textContent = ""; return showAuthError(error.message); }
  status.textContent = "Klart. Om adressen finns får du ett mejl med en länk inom några minuter. Kolla även skräpposten.";
}

async function onNewPassword(e) {
  e.preventDefault();
  const pw = document.getElementById("newPassword").value, pw2 = document.getElementById("newPassword2").value;
  if (pw !== pw2) return showAuthError("Lösenorden är inte likadana.");
  const { error } = await sb.auth.updateUser({ password: pw });
  if (error) return showAuthError(error.message);
  passwordRecovery = false;
  history.replaceState(null, "", location.pathname);
  await loadSessionAndRoute();
}

async function onLogin(e) {
  e.preventDefault();
  document.getElementById("authError").classList.add("hidden");
  const email = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) return showAuthError(error.message);
  await loadSessionAndRoute();
}

async function onSignup(e) {
  e.preventDefault();
  document.getElementById("authError").classList.add("hidden");
  const email = document.getElementById("signupEmail").value.trim();
  const password = document.getElementById("signupPassword").value;
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) return showAuthError(error.message);

  if (!data.session) {
    document.getElementById("authNotice").textContent =
      "Konto skapat. Kolla din e-post för bekräftelselänk, logga sedan in.";
    document.getElementById("authNotice").classList.remove("hidden");
    switchAuthTab("login");
    return;
  }
  await loadSessionAndRoute();
}

async function onCreateOrg(e) {
  e.preventDefault();
  document.getElementById("authError").classList.add("hidden");
  const name = document.getElementById("orgName").value.trim();
  const orgNumber = document.getElementById("orgNumber").value.trim();
  const fullName = document.getElementById("orgFullName").value.trim();
  if (!document.getElementById("orgAcceptTerms").checked) {
    return showAuthError("Du behöver godkänna användarvillkoren och PUB-avtalet för att skapa en firma.");
  }

  const { data, error } = await sb.rpc("create_organization", {
    p_name: name, p_org_number: orgNumber, p_full_name: fullName,
    p_terms_version: TERMS_VERSION, p_dpa_version: DPA_VERSION,
    p_user_agent: navigator.userAgent,
  });
  if (error) return showAuthError(error.message);

  const row = Array.isArray(data) ? data[0] : data;
  alert(
    "Firma skapad!\n\nInbjudningskod för dina kollegor (max 5 till): " +
    row.invite_code +
    "\n\nDu hittar koden igen under \"Min firma\" uppe till höger."
  );
  await loadSessionAndRoute();
}

async function onJoinOrg(e) {
  e.preventDefault();
  document.getElementById("authError").classList.add("hidden");
  const inviteCode = document.getElementById("joinInviteCode").value.trim().toLowerCase();
  const fullName = document.getElementById("joinFullName").value.trim();

  const { error } = await sb.rpc("join_organization_by_code", {
    p_invite_code: inviteCode, p_full_name: fullName,
  });
  if (error) return showAuthError(error.message);
  await loadSessionAndRoute();
}

async function pendingCount() {
  const certs = await idbGetAll("pending_certificates").catch(() => []);
  const photos = await idbGetAll("pending_photos").catch(() => []);
  return { certs: certs.length, photos: photos.length, total: certs.length + photos.length };
}

// Det som ligger i kön finns bara i telefonen. Försök synka först, och varna
// tydligt om något fortfarande inte har kommit upp till servern.
async function onLogout() {
  let p = await pendingCount();
  if (p.total && navigator.onLine) {
    await syncPending();
    p = await pendingCount();
  }
  if (p.total) {
    const delar = [];
    if (p.certs) delar.push(`${p.certs} intyg`);
    if (p.photos) delar.push(`${p.photos} foto${p.photos > 1 ? "n" : ""}`);
    const ok = confirm(
      `VARNING: ${delar.join(" och ")} har inte synkats till servern ännu.\n\n` +
      `Det finns bara i den här telefonen. ` +
      (navigator.onLine ? "Synkningen lyckades inte just nu." : "Du har ingen uppkoppling just nu.") +
      `\n\nLoggar du ut kan det gå förlorat. Tryck Avbryt, vänta tills du har täckning och tryck Synka nu.\n\n` +
      `Vill du ändå logga ut?`);
    if (!ok) { updateSyncBadge(); return; }
  }
  autospara();
  autosparBas = null;
  await sb.auth.signOut();
}

// ==================================================================
// VIEW MANAGEMENT
// ==================================================================

function showView(view) {
  document.getElementById("view-auth").classList.toggle("hidden", view !== "auth");
  document.getElementById("view-dashboard").classList.toggle("hidden", view !== "dashboard");
  document.getElementById("view-editor").classList.toggle("hidden", view !== "editor");
  document.getElementById("view-org").classList.toggle("hidden", view !== "org");
  document.getElementById("view-admin").classList.toggle("hidden", view !== "admin");
  document.getElementById("view-disabled").classList.toggle("hidden", view !== "disabled");
  // Adminkontot har ingen egen firma
  const isAdmin = !!(currentProfile && currentProfile.is_global_admin);
  const noOrg = !!(currentProfile && !currentProfile.org_id);
  document.getElementById("btnAdmin").classList.toggle("hidden", !isAdmin);
  document.getElementById("btnMyOrg").classList.toggle("hidden", noOrg || view === "disabled");
  document.getElementById("btnNewCertificate").classList.toggle("hidden", noOrg);
  document.getElementById("topbarUser").classList.toggle("hidden", view === "auth");
}

// ==================================================================
// DASHBOARD
// ==================================================================

async function goToDashboard() {
  autospara();
  autosparBas = null;
  autosparStatus("");
  showView("dashboard");
  document.getElementById("topbarUserName").textContent =
    currentProfile.full_name || currentUser.email;

  const orgFilterBar = document.getElementById("orgFilterBar");
  if (currentProfile.is_global_admin) {
    orgFilterBar.classList.remove("hidden");
    await populateOrgFilter();
  } else {
    orgFilterBar.classList.add("hidden");
    currentOrgFilter = null;
  }

  await loadCertificates();
  visaAutosparade();
}

async function populateOrgFilter() {
  const { data: orgs } = await sb.from("organizations").select("id, name").order("name");
  const sel = document.getElementById("orgFilterSelect");
  sel.innerHTML = '<option value="">Alla firmor</option>' +
    (orgs || []).map(o => `<option value="${o.id}">${escapeHtml(o.name)}</option>`).join("");
}

async function loadCertificates() {
  let remote = [];
  if (navigator.onLine) {
    const hamta = () => {
      let query = sb
        .from("certificates")
        .select("id, client_id, status, fastighetsbeteckning, kommun, installationsadress, anlaggningsdatum, updated_at, org_id" + (lasningFinns ? ", locked_at, version" : ""))
        .order("updated_at", { ascending: false });
      if (currentOrgFilter) query = query.eq("org_id", currentOrgFilter);
      return query;
    };
    let { data, error } = await hamta();
    if (error && error.code === "42703" && lasningFinns) {
      lasningFinns = false; // databasen saknar migration 010: appen fungerar som förut, utan låsning
      ({ data, error } = await hamta());
    }
    if (error) console.error(error);
    remote = data || [];
  }

  const pendingAll = await idbGetAll("pending_certificates").catch(() => []);
  const pending = pendingAll.filter(p => !currentOrgFilter || p.org_id === currentOrgFilter);
  const remoteClientIds = new Set(remote.map(r => r.client_id));
  const localOnly = pending
    .filter(p => !remoteClientIds.has(p.client_id))
    .map(p => ({
      id: null,
      client_id: p.client_id,
      status: p.status || "utkast",
      fastighetsbeteckning: p.fastighetsbeteckning,
      kommun: p.kommun,
      installationsadress: p.installationsadress,
      anlaggningsdatum: p.anlaggningsdatum,
      updated_at: p.updated_at || new Date().toISOString(),
      org_id: p.org_id,
      _pendingSync: true,
    }));

  const combined = [...localOnly, ...remote].sort(
    (a, b) => new Date(b.updated_at) - new Date(a.updated_at)
  );
  renderCertificateList(combined);
}

function renderCertificateList(list) {
  document.getElementById("certCount").textContent = `${list.length} intyg`;
  const container = document.getElementById("certList");
  if (!list.length) {
    container.innerHTML = '<div class="empty-state">Inga intyg ännu. Klicka på "Nytt intyg" för att börja.</div>';
    return;
  }
  container.innerHTML = list.map(c => {
    let pillClass = c.status === "klar" ? "klar" : "";
    let pillText = c.status === "klar" ? "Klar" : "Utkast";
    if (c.locked_at) { pillClass = "last"; pillText = "🔒 Låst"; }
    if (c.version > 1) pillText += ` · v${c.version}`;
    if (c._pendingSync) { pillClass = "pending"; pillText = "Väntar på synk"; }
    return `
      <div class="cert-card" data-id="${c.id || ""}" data-client-id="${c.client_id || ""}">
        <div class="row1">
          <div class="title">${escapeHtml(c.fastighetsbeteckning || "Namnlöst intyg")}</div>
          <span class="status-pill ${pillClass}">${pillText}</span>
        </div>
        <div class="meta">
          ${escapeHtml(c.installationsadress || "")}${c.installationsadress ? " · " : ""}${escapeHtml(c.kommun || "")}
          ${c.anlaggningsdatum ? " · " + c.anlaggningsdatum : ""}
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll(".cert-card").forEach(card => {
    card.onclick = () => {
      const auto = autosparade().find(a => (a.id && a.id === card.dataset.id) || (a.client_id === card.dataset.clientId));
      if (auto && confirm(`Det finns ändringar från ${autosparTid(auto)} som inte är sparade.\n\nOK = fortsätt med dem\nAvbryt = öppna den sparade versionen (ändringarna ligger kvar i listan)`)) return fortsattAutosparad(auto);
      openEditor(card.dataset.id || null, card.dataset.clientId || null);
    };
  });
}

// ==================================================================
// MIN FIRMA
// ==================================================================

let currentOrg = null;
const MAX_USERS = 6;
const TERMS_VERSION = "v1.1_2027-02-01";
const DPA_VERSION = "v1.1_2027-02-01";

async function openOrgView() {
  if (!navigator.onLine) {
    alert("Min firma kräver internetanslutning.");
    return;
  }
  showView("org");
  // org_number läses inte direkt (det kan vara ägarens personnummer); ägaren får det via my_org_number()
  let { data: org, error } = await sb
    .from("organizations")
    .select("id, name, invite_code, details")
    .eq("id", currentProfile.org_id)
    .maybeSingle();
  if (error) {
    // Migration 005 ännu inte körd: läs som förut
    ({ data: org, error } = await sb.from("organizations")
      .select("id, name, org_number, invite_code").eq("id", currentProfile.org_id).maybeSingle());
  }
  if (error || !org) {
    console.error(error);
    document.getElementById("orgViewName").textContent = "Kunde inte läsa firman";
    return;
  }
  currentOrg = org;
  document.getElementById("orgViewName").textContent = org.name;
  const isOwner = currentProfile.role === "owner" || currentProfile.is_global_admin;
  let orgNr = org.org_number || "";
  if (!orgNr && isOwner) {
    const { data: nr } = await sb.rpc("my_org_number");
    orgNr = nr || "";
  }
  document.getElementById("orgViewNumber").textContent = orgNr && isOwner ? "Org.nr " + orgNr : "";
  org._orgNr = isOwner ? orgNr : "";
  fillOrgDetailsForms(org, isOwner, orgNr);
  document.getElementById("orgInviteCode").textContent = org.invite_code;
  document.getElementById("btnNewInviteCode").classList.toggle(
    "hidden", !(currentProfile.role === "owner" || currentProfile.is_global_admin)
  );
  document.getElementById("btnShareInvite").classList.toggle("hidden", !navigator.share);
  await loadOrgMembers();
  await loadLegalInfo();
}

async function loadLegalInfo() {
  const el = document.getElementById("orgLegalInfo");
  const { data } = await sb
    .from("legal_acceptances")
    .select("accepted_at, terms_version, user_id")
    .eq("org_id", currentProfile.org_id)
    .order("accepted_at", { ascending: false })
    .limit(1);
  if (data && data.length) {
    const a = data[0];
    el.textContent = `Godkända ${a.accepted_at.slice(0, 10)} (version ${a.terms_version}).`;
  } else {
    el.textContent = "Avtalen som gäller för firman:";
  }
}

async function loadOrgMembers() {
  const { data: members, error } = await sb
    .from("profiles")
    .select("id, full_name, role, created_at")
    .eq("org_id", currentProfile.org_id)
    .order("created_at");
  const list = document.getElementById("orgMemberList");
  if (error) {
    console.error(error);
    list.innerHTML = '<div class="empty-state">Kunde inte läsa användarna.</div>';
    return;
  }
  const n = (members || []).length;
  document.getElementById("orgSeatsInfo").textContent =
    `${n} av ${MAX_USERS} platser använda` + (n >= MAX_USERS ? " — firman är full." : ".");
  list.innerHTML = (members || []).map(m => `
    <div class="cert-card" style="cursor:default;">
      <div class="row1">
        <div class="title">${escapeHtml(m.full_name || "Namn saknas")}${m.id === currentProfile.id ? " (du)" : ""}</div>
        <span class="status-pill ${m.role === "owner" ? "klar" : ""}">${m.role === "owner" ? "Ägare" : "Medlem"}</span>
      </div>
      <div class="meta">Med sedan ${escapeHtml((m.created_at || "").slice(0, 10))}</div>
    </div>
  `).join("");
}

function inviteText() {
  return `Gå med i ${currentOrg.name} i Utförandeintyg:\n` +
    `${location.origin}\n\n` +
    `Skapa konto → Gå med i firma\n` +
    `Inbjudningskod: ${currentOrg.invite_code}`;
}

async function copyInvite() {
  if (!currentOrg) return;
  try {
    await navigator.clipboard.writeText(inviteText());
    flashButton("btnCopyInvite", "Kopierat ✓");
  } catch (e) {
    prompt("Kopiera inbjudan:", inviteText());
  }
}

async function shareInvite() {
  if (!currentOrg || !navigator.share) return;
  try {
    await navigator.share({ title: "Inbjudan till " + currentOrg.name, text: inviteText() });
  } catch (e) { /* avbrutet av användaren */ }
}

async function regenerateInviteCode() {
  if (!currentOrg) return;
  if (!confirm("Skapa en ny kod? Den gamla koden slutar fungera direkt. Befintliga användare påverkas inte.")) return;
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const code = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  const { data, error } = await sb
    .from("organizations")
    .update({ invite_code: code })
    .eq("id", currentOrg.id)
    .select("invite_code");
  if (error || !data || !data.length) {
    console.error(error);
    alert("Kunde inte byta kod. Bara firmans ägare kan göra det.");
    return;
  }
  currentOrg.invite_code = data[0].invite_code;
  document.getElementById("orgInviteCode").textContent = currentOrg.invite_code;
}

// ==================================================================
// ADMIN
// ==================================================================

let adminOrgs = [];

function adminBars(elId, counts, labelFn) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...rows.map(r => r[1]));
  document.getElementById(elId).innerHTML = rows.length ? rows.map(([k, n]) => `
    <div class="admin-bar"><span class="lbl" title="${escapeHtml(labelFn ? labelFn(k) : k)}">${escapeHtml(labelFn ? labelFn(k) : k)}</span>
      <span class="track"><span class="fill" style="display:block;width:${(100 * n / max).toFixed(1)}%"></span></span>
      <span class="n">${n}</span></div>`).join("") : '<div class="empty-state">Inga intyg ännu.</div>';
}

async function goToAdmin() {
  if (!currentProfile || !currentProfile.is_global_admin) return;
  showView("admin");
  document.getElementById("topbarUserName").textContent = currentProfile.full_name || "Admin";
  if (!navigator.onLine) {
    document.getElementById("adminOrgList").innerHTML = '<div class="empty-state">Adminvyn kräver internetanslutning.</div>';
    return;
  }
  const [{ data: orgs, error }, { data: certs }, { data: users }] = await Promise.all([
    sb.rpc("admin_orgs"),
    sb.from("certificates").select("id, status, kommun, created_at, org_id, fabrikat:form_data->>anl_fabrikat"),
    sb.from("profiles").select("id, org_id, full_name, role, created_at").not("org_id", "is", null).order("created_at"),
  ]);
  if (error) {
    console.error(error);
    document.getElementById("adminOrgList").innerHTML = `<div class="empty-state">Kunde inte läsa firmorna: ${escapeHtml(error.message)}</div>`;
    return;
  }
  adminOrgs = orgs || [];
  const list = certs || [];
  const now = new Date(), ym = d => d.slice(0, 7);
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const stats = [
    [adminOrgs.length, "firmor"],
    [(users || []).length, "användare"],
    [list.length, "intyg totalt"],
    [list.filter(c => (c.created_at || "").startsWith(thisMonth)).length, "intyg denna månad"],
  ];
  document.getElementById("adminStats").innerHTML = stats.map(([n, t]) => `<div class="admin-stat"><b>${n}</b><span>${t}</span></div>`).join("");

  // Senaste 12 månaderna, även tomma
  const months = {};
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`] = 0;
  }
  const byKommun = {}, byFab = {};
  list.forEach(c => {
    const m = ym(c.created_at || ""); if (m in months) months[m]++;
    const k = (c.kommun || "").trim() || "Ej angiven"; byKommun[k] = (byKommun[k] || 0) + 1;
    const f = c.fabrikat || "ej_angivet"; byFab[f] = (byFab[f] || 0) + 1;
  });
  // Månader i tidsordning, inte efter antal
  const mEl = document.getElementById("adminByMonth"), mMax = Math.max(1, ...Object.values(months));
  mEl.innerHTML = Object.entries(months).map(([k, n]) => `
    <div class="admin-bar"><span class="lbl">${k}</span>
      <span class="track"><span class="fill" style="display:block;width:${(100 * n / mMax).toFixed(1)}%"></span></span>
      <span class="n">${n}</span></div>`).join("");
  adminBars("adminByKommun", byKommun);
  adminBars("adminByFabrikat", byFab, k => k === "ej_angivet" ? "Ej angivet" : (anlFabrikat(k)?.label || k));

  const usersByOrg = {};
  (users || []).forEach(u => (usersByOrg[u.org_id] ||= []).push(u));
  document.getElementById("adminOrgList").innerHTML = adminOrgs.length ? adminOrgs.map(o => `
    <div class="cert-card admin-org" style="cursor:default;" data-org="${o.id}">
      <div class="row1">
        <div class="title">${escapeHtml(o.name)}</div>
        <span class="status-pill ${o.disabled ? "off" : "klar"}">${o.disabled ? "Avstängd" : "Aktiv"}</span>
      </div>
      <div class="meta">Org.nr ${escapeHtml(o.org_number || "–")} · ägare ${escapeHtml(o.owner_name || "–")} · ${o.users} användare · ${o.certs} intyg (${o.certs_klar} klara)
        · senast ${escapeHtml((o.last_activity || "").slice(0, 10) || "–")} · sedan ${escapeHtml((o.created_at || "").slice(0, 10))}</div>
      <div class="users">${(usersByOrg[o.id] || []).map(u => `
        <div><span>${escapeHtml(u.full_name || "Namn saknas")} (${u.role === "owner" ? "ägare" : "medlem"})</span>
          <button type="button" class="link-btn" data-remove-user="${u.id}" data-name="${escapeHtml(u.full_name || "")}">Ta bort</button></div>`).join("")}</div>
      <div class="actions">
        <button type="button" class="primary-btn small-btn" data-show-certs="${o.id}">Visa intyg</button>
        <button type="button" class="btn-ghost btn-ghost-dark" data-toggle-org="${o.id}" data-disabled="${o.disabled}">${o.disabled ? "Aktivera firman" : "Stäng av firman"}</button>
      </div>
    </div>`).join("") : '<div class="empty-state">Inga firmor ännu.</div>';
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-show-certs],[data-toggle-org],[data-remove-user]");
  if (!t || !document.getElementById("view-admin") || document.getElementById("view-admin").classList.contains("hidden")) return;
  if (t.dataset.showCerts) {
    await goToDashboard();
    currentOrgFilter = t.dataset.showCerts;
    document.getElementById("orgFilterSelect").value = currentOrgFilter;
    await loadCertificates();
  } else if (t.dataset.toggleOrg) {
    const off = t.dataset.disabled !== "true";
    const org = adminOrgs.find(o => o.id === t.dataset.toggleOrg);
    if (!confirm(off
      ? `Stänga av ${org?.name}? Firmans användare kommer inte åt något förrän firman aktiveras igen. Inget raderas.`
      : `Aktivera ${org?.name} igen?`)) return;
    const { error } = await sb.rpc("admin_set_org_disabled", { p_org_id: t.dataset.toggleOrg, p_disabled: off });
    if (error) return alert("Kunde inte ändra: " + error.message);
    await goToAdmin();
  } else if (t.dataset.removeUser) {
    if (!confirm(`Ta bort ${t.dataset.name || "användaren"} ur firman? Användarens intyg ligger kvar i firman. Kontot finns kvar men ser ingenting förrän det går med i en firma igen.`)) return;
    const { error } = await sb.rpc("admin_remove_user", { p_user_id: t.dataset.removeUser });
    if (error) return alert("Kunde inte ta bort: " + error.message);
    await goToAdmin();
  }
});

// ---------- Firmans och användarens uppgifter (fylls i nya intyg) ----------

const ORG_DETAIL_KEYS = ["adress", "postnr", "ort", "telefon", "epost", "faktura_linje1", "faktura_linje2", "faktura_postnr", "faktura_stad"];

function cacheOrgContext(ctx) {
  try { localStorage.setItem("orgContext_" + currentProfile.org_id, JSON.stringify(ctx)); } catch {}
}

async function loadOrgContext() {
  let ctx = null;
  try { ctx = JSON.parse(localStorage.getItem("orgContext_" + currentProfile.org_id) || "null"); } catch {}
  if (navigator.onLine) {
    const [{ data: org }, { data: me }] = await Promise.all([
      sb.from("organizations").select("name, details").eq("id", currentProfile.org_id).maybeSingle(),
      sb.from("profiles").select("full_name, phone, email").eq("id", currentProfile.id).maybeSingle(),
    ]);
    if (org || me) {
      ctx = { name: org?.name || ctx?.name || "", details: org?.details || ctx?.details || {},
              me: { ...(ctx?.me || {}), ...(me || {}) } };
      cacheOrgContext(ctx);
    }
  }
  return ctx || { name: "", details: {}, me: {} };
}

async function prefillInstallator(form) {
  const ctx = await loadOrgContext();
  const d = ctx.details || {}, me = ctx.me || {};
  const el = form.elements;
  const set = (name, v) => { if (el[name] && !el[name].value && v) el[name].value = v; };
  const namn = (me.full_name || currentProfile.full_name || "").trim().split(/\s+/);
  set("firma", ctx.name);
  set("fornamn", namn.length > 1 ? namn.slice(0, -1).join(" ") : namn[0]);
  set("efternamn", namn.length > 1 ? namn[namn.length - 1] : "");
  set("email", me.email || (currentUser && currentUser.email) || d.epost);
  set("telefon", me.phone || d.telefon);
  set("faktura_linje1", d.faktura_linje1 || d.adress);
  set("faktura_linje2", d.faktura_linje2);
  set("faktura_postnr", d.faktura_postnr || d.postnr);
  set("faktura_stad", d.faktura_stad || d.ort);
}

function fillOrgDetailsForms(org, isOwner, orgNr) {
  const of = document.getElementById("orgDetailsForm");
  document.getElementById("orgIdentityFields").classList.toggle("hidden", !isOwner);
  of.elements.firmanamn.value = org.name || "";
  of.elements.orgnummer.value = isOwner ? (orgNr || "") : "";
  const d = org.details || {};
  ORG_DETAIL_KEYS.forEach(k => { of.elements[k].value = d[k] || ""; of.elements[k].disabled = !isOwner; });
  document.getElementById("btnSaveOrgDetails").classList.toggle("hidden", !isOwner);
  document.getElementById("orgDetailsHint").textContent = isOwner
    ? "Fylls i automatiskt i nya intyg."
    : "Fylls i automatiskt i nya intyg. Bara firmans ägare kan ändra dem.";
  document.getElementById("orgDetailsStatus").textContent = "";
  document.getElementById("myDetailsStatus").textContent = "";
  sb.from("profiles").select("full_name, phone, email").eq("id", currentProfile.id).maybeSingle()
    .then(({ data }) => {
      const mf = document.getElementById("myDetailsForm").elements;
      mf.full_name.value = data?.full_name || currentProfile.full_name || "";
      mf.phone.value = data?.phone || "";
      mf.email.value = data?.email || (currentUser && currentUser.email) || "";
    });
}

async function saveOrgDetails() {
  const of = document.getElementById("orgDetailsForm").elements;
  const details = {};
  ORG_DETAIL_KEYS.forEach(k => { const v = of[k].value.trim(); if (v) details[k] = v; });
  const status = document.getElementById("orgDetailsStatus");
  status.textContent = "Sparar…";
  // Namn och org.nr ändras via en egen funktion (org.nr får inte läsas direkt)
  const namn = of.firmanamn.value.trim(), nr = of.orgnummer.value.trim();
  if (namn !== (currentOrg.name || "") || (nr && nr !== (currentOrg._orgNr || ""))) {
    const { error: idErr } = await sb.rpc("update_org_identity", { p_name: namn, p_org_number: nr || currentOrg._orgNr || "" });
    if (idErr) { status.textContent = idErr.message; return; }
    currentOrg.name = namn; currentOrg._orgNr = nr || currentOrg._orgNr;
    document.getElementById("orgViewName").textContent = namn;
    document.getElementById("orgViewNumber").textContent = currentOrg._orgNr ? "Org.nr " + currentOrg._orgNr : "";
  }
  const { data, error } = await sb.from("organizations").update({ details })
    .eq("id", currentProfile.org_id).select("details");
  if (error || !data || !data.length) {
    console.error(error);
    status.textContent = error && /details/.test(error.message)
      ? "Databasen behöver uppdateras (kör SQL/005 i Supabase)." : "Kunde inte spara.";
    return;
  }
  status.textContent = "Sparat ✓";
  const ctx = await loadOrgContext(); cacheOrgContext({ ...ctx, name: currentOrg.name, details });
}

async function saveMyDetails() {
  const mf = document.getElementById("myDetailsForm").elements;
  const upd = { full_name: mf.full_name.value.trim(), phone: mf.phone.value.trim() || null, email: mf.email.value.trim() || null };
  const status = document.getElementById("myDetailsStatus");
  status.textContent = "Sparar…";
  const { data, error } = await sb.from("profiles").update(upd).eq("id", currentProfile.id).select("id");
  if (error || !data || !data.length) {
    console.error(error);
    status.textContent = error && /phone|email/.test(error.message)
      ? "Databasen behöver uppdateras (kör SQL/005 i Supabase)." : "Kunde inte spara.";
    return;
  }
  currentProfile.full_name = upd.full_name;
  status.textContent = "Sparat ✓";
  await loadOrgMembers();
}

function flashButton(id, text) {
  const btn = document.getElementById(id);
  const old = btn.textContent;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1500);
}

// ==================================================================
// EDITOR
// ==================================================================

// ---------- Bäddens yta och avstånd till grundvatten ----------
const _num = v => { const t = String(v ?? "").trim().replace(",", ".").replace(/[−–]/g, "-"); return t === "" || isNaN(+t) ? null : +t; };
const _fmt = (n, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toString().replace(".", ",");

function updateBaddYta() {
  const el = document.getElementById("certForm").elements;
  const l = _num(el.badd_langd.value), b = _num(el.badd_bredd.value);
  if (l !== null && b !== null && l > 0 && b > 0) el.matt_badd.value = `${_fmt(l, 2)} × ${_fmt(b, 2)} m = ${_fmt(l * b)} m²`;
  else if (el.badd_langd.value || el.badd_bredd.value) el.matt_badd.value = "";
}

// ---------- Bäddar: visar bara frågorna som hör till vald efterföljande rening ----------
// Intyg som markerades klara före ombyggnaden saknar form_version. De behåller alla sina gamla frågor.
const gammaltFormular = () => _el().form_version.value !== "2";

// Den bädd frågorna gäller: första delanläggningen som har en egen rening efter tanken
function baddTyp() {
  const el = _el();
  return [1, ...(anl2Aktiv() ? [2] : [])].map(n => el[ANL_SLOT[n].efter].value).find(e => e && e !== EFTER_INGEN && e !== EFTER_GEMENSAM) || "";
}

function faltDolt(name) {
  const x = _el()[name];
  for (let p = x.closest ? x : x[0]; p && p.id !== "certForm"; p = p.parentElement) if (p.classList.contains("hidden")) return true;
  return false;
}

function updateBaddar() {
  const el = _el(), gammal = gammaltFormular(), typ = baddTyp();
  const sys = el.spridningssystem.value, moduler = sys.startsWith("Moduler"), plattor = sys === "Moduler på spridarplattor";
  const ingen = [el.anl_efter.value].includes(EFTER_INGEN) && !typ; // bara sluten tank
  const badd1 = gammal || (!!typ && typ !== "Utsläppsbädd" && typ !== "Utsläpp direkt till dike");
  const ubfraga = !gammal && badd1 && typ !== "Infiltration";
  const ub = !gammal && (typ === "Utsläppsbädd" || (ubfraga && el.ub_finns.value === "Ja"));
  const visa = {
    gammal, ny: !gammal, ejvald: !gammal && !typ && !ingen, badd1, ubfraga, ub, ubblock: ubfraga || ub,
    markbadd: typ === "Markbädd", dranering: gammal || typ !== "Infiltration",
    moduler, plattor, ejplattor: !plattor, modulantal: gammal || moduler || typ === "Biomoduler / kompaktfilter",
    utslapp: gammal || (!!typ && typ !== "Infiltration"),
    gvavst: badd1 || typ === "Utsläppsbädd", gvror: gammal || el.gvror.value === "Ja",
    gvrorniva: gammal || (arLast() && !!el.gvror_niva.value), // slogs ihop med gv_djup_cm
  };
  document.querySelectorAll("#certForm [data-visa]").forEach(e => e.classList.toggle("hidden", !e.dataset.visa.split(" ").every(v => visa[v])));
  document.getElementById("badd1Rubrik").textContent = gammal ? "Recipient" : (typ === "Annat" ? "Bädd" : typ);
  const iRor = el.gvror.value === "Ja";
  document.getElementById("gvDjupLabel").textContent = iRor ? "Uppmätt grundvatten under markytan, i grundvattenröret" : "Uppmätt grundvatten under markytan";
  document.getElementById("gvDjupHint").textContent = iRor ? "Mät från markytan ner till vattnet i röret." : "Djupet ni såg eller mätte när ni grävde.";
  const forst = !gammal && typ === "Infiltration";
  document.getElementById("markbaddLagerLabel").textContent = forst ? "Höjd förstärkningslager (om det finns)" : "Höjd markbäddslager";
  document.getElementById("markbaddFraktionLabel").textContent = forst ? "Fraktion, förstärkningslager" : "Fraktion, markbäddslager";
  document.getElementById("spridningHojdLabel").textContent = !gammal && typ === "Utsläppsbädd"
    ? "Utsläppsbäddens botten över högsta grundvattenyta" : "Infiltrationsnivå över högsta grundvattenyta";
}

function updateUbYta() {
  const el = _el(), l = _num(el.ub_langd.value), b = _num(el.ub_bredd.value);
  el.ub_matt.value = l > 0 && b > 0 ? `${_fmt(l, 2)} × ${_fmt(b, 2)} m = ${_fmt(l * b)} m²` : "";
}

// Utkast från före ombyggnaden: för över svaren till de nya frågorna. Inget gammalt svar raderas.
function uppgraderaUtkast(el) {
  if (!gammaltFormular() || arLast() || (currentCertificate && currentCertificate.status === "klar")) return;
  el.form_version.value = "2";
  const satt = (n, v) => { const r = [...el[n]].find(x => x.value === v); if (r && !el[n].value) r.checked = true; };
  const djup = _num(el.grundvatten_djup.value);
  if (djup !== null && !el.gv_djup_cm.value) el.gv_djup_cm.value = _fmt(djup * 100, 0);
  if (djup === null && el.gvror_niva.value) el.gv_djup_cm.value = el.gvror_niva.value;
  if (el.badd_gummi.checked !== el.badd_utan_gummi.checked) satt("markbadd_tatning", el.badd_gummi.checked ? "Tät (gummiduk)" : "Otät");
  const rec = [["rec_infiltration", "Infiltrerar i marken"], ["rec_oppet_dike", "Dike"], ["rec_tackt_dike", "Trumma eller täckt dike"], ["rec_sjo", "Sjö"], ["rec_back", "Bäck eller å"], ["rec_annat_cb", "Annat"]].filter(([n]) => el[n].checked);
  if (rec.length === 1) satt("utslapp_till", rec[0][1]);
  const annat = el.rec_annat_text.value.trim();
  if (annat && !el.utslappspunkt.value.includes(annat)) el.utslappspunkt.value = [el.utslappspunkt.value.trim(), annat].filter(Boolean).join(", ");
}

// Äldre intyg har "5,5x2" i fritext – dela upp i längd och bredd
function migrateBaddMatt(el) {
  if (el.badd_langd.value || el.badd_bredd.value || !el.matt_badd.value) return;
  const m = el.matt_badd.value.match(/(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/i);
  if (m) { el.badd_langd.value = m[1]; el.badd_bredd.value = m[2]; updateBaddYta(); }
}

function updateGvBerakning() {
  const el = document.getElementById("certForm").elements;
  const sys = (document.querySelector('input[name="spridningssystem"]:checked') || {}).value || "";
  const moduler = sys.startsWith("Moduler");
  const plattor = sys === "Moduler på spridarplattor";
  updateBaddar();
  // Spridarplattor ersätter spridningslagret. Moduler direkt på sand/grus: frivilligt. Rör: krävs.
  const req = document.getElementById("spridningslagerReq");
  req.classList.toggle("req", !moduler);
  req.classList.toggle("hidden", moduler);
  el.spridningslager_hojd.required = !moduler;
  if (moduler) el.spridningslager_hojd.closest(".field-group").classList.remove("missing");
  document.getElementById("infilUkLabel").textContent = moduler
    ? (plattor ? "Underkant spridarplattor (+ över, − under mark)" : "Underkant moduler (+ över, − under mark)")
    : "Underkant spridningslager (+ över, − under mark)";

  const out = document.getElementById("gvBerakning");
  const gv = _num(el.gv_hogsta_niva.value);
  // Bara utsläppsbädd (t.ex. efter minireningsverk): räkna från dess botten
  const baraUb = !gammaltFormular() && baddTyp() === "Utsläppsbädd";
  const uk = _num(baraUb ? el.ub_uk_niva.value : el.infil_uk_niva.value);
  const modul = _num(el.modul_hojd.value) ?? 0, platta = plattor ? (_num(el.platta_hojd.value) ?? 0) : 0;
  out.className = "hint no-print";
  el.spridning_hojd.readOnly = false;
  if (baraUb ? uk === null || gv === null : !sys || uk === null || gv === null) {
    out.textContent = baraUb ? "Fyll i utsläppsbäddens botten och högsta grundvattennivå, så räknas avståndet ut."
      : "Välj spridningssystem och fyll i nivåerna, så räknas avståndet till grundvattnet ut.";
    return;
  }
  if (!baraUb && plattor && _num(el.platta_hojd.value) === null) { out.textContent = "Fyll i spridarplattans höjd."; return; }
  if (!baraUb && moduler && _num(el.modul_hojd.value) === null) { out.textContent = "Fyll i modulens höjd."; return; }
  const infil = uk + (moduler && !baraUb ? platta + modul : 0);   // infiltrationsnivå, cm i förhållande till mark
  const avst = Math.round(infil - gv);
  // Ett låst intyg visar det som låstes. Annars gäller alltid uträkningen, så att siffran inte kan skilja sig från nivåerna.
  if (!arLast()) el.spridning_hojd.value = avst;
  el.spridning_hojd.readOnly = true;
  const delar = moduler
    ? `${_fmt(uk, 0)}${plattor ? ` + ${_fmt(platta, 0)} (platta)` : ""} + ${_fmt(modul, 0)} (modul) = ${_fmt(infil, 0)} cm`
    : `${_fmt(infil, 0)} cm (underkant spridningslager)`;
  const bas = `${baraUb ? `Utsläppsbäddens botten ${_fmt(uk, 0)} cm` : `Infiltrationsnivå ${delar}`}. Avstånd till högsta grundvattennivå: ${_fmt(avst / 100, 2)} m.`;
  // Ställer beslutet inget krav på avstånd (t.ex. utsläppsbädd efter minireningsverk) bedöms det inte
  const villkor = getVillkor();
  if (villkor.length && !villkor.some(v => v.typ === "gv_avstand")) {
    out.textContent = bas + " Beslutet har inget villkor om avstånd till grundvatten.";
    return;
  }
  if (avst >= 100) { out.textContent = bas + " ✓ Minst 1 m."; out.classList.add("ok"); }
  else if (avst >= 50) { out.textContent = bas + " Under 1 m – tillåts bara kortare perioder (högst 2 månader per år). Kontrollera mot beslutet."; out.classList.add("varning"); }
  else { out.textContent = bas + " Under 0,5 m – får aldrig förekomma enligt de flesta beslut."; out.classList.add("fel"); }
}

// ---------- Rimlighetskontroll av enheter ----------
// cm-fält där ett litet värde nästan alltid är meter, och m-fält där ett stort värde nästan alltid är cm
const ENHET_CM = ["t1_inlopp_markytan", "t2_inlopp_markytan", "t3_inlopp_markytan", "gvror_niva", "spridning_hojd",
  "spridningslager_hojd", "markbadd_hojd", "dranering_hojd", "gv_djup_cm", "ub_hojd"];
const ENHET_CM_SIGNERAD = ["gv_hogsta_niva", "infil_uk_niva", "spridning_mark", "ub_uk_niva"];
const ENHET_M = { grundvatten_djup: 10, gvror_avstand: 30, badd_langd: 50, badd_bredd: 50, spridning_langd: 50, ub_langd: 50, ub_bredd: 50 };

function kollaEnhet(input) {
  const n = input.name, v = _num(input.value);
  if (v === null || v === 0) return;
  const label = fieldGroupLabel(input.closest(".field-group")) || n;
  const sätt = x => { input.value = String(Math.round(x * 100) / 100).replace(".", input.type === "number" ? "." : ","); input.dispatchEvent(new Event("input", { bubbles: true })); };
  if (ENHET_CM.includes(n) && Math.abs(v) < 10) {
    if (confirm(`${label}: ${input.value} cm är väldigt lite.\n\nMenar du ${input.value} m (= ${Math.round(v * 100)} cm)?\n\nOK = ändra till ${Math.round(v * 100)} cm`)) sätt(v * 100);
  } else if (ENHET_CM_SIGNERAD.includes(n) && /[.,]/.test(input.value) && Math.abs(v) < 5) {
    if (confirm(`${label}: ${input.value} cm?\n\nFältet är i cm. Menar du ${input.value} m (= ${Math.round(v * 100)} cm)?\n\nOK = ändra till ${Math.round(v * 100)} cm`)) sätt(v * 100);
  } else if (ENHET_M[n] !== undefined && Math.abs(v) > ENHET_M[n]) {
    if (confirm(`${label}: ${input.value} m är väldigt mycket.\n\nMenar du ${input.value} cm (= ${_fmt(v / 100, 2)} m)?\n\nOK = ändra till ${_fmt(v / 100, 2)} m`)) sätt(v / 100);
  }
}

function wireBaddOchGv() {
  const form = document.getElementById("certForm");
  [...ENHET_CM, ...ENHET_CM_SIGNERAD, ...Object.keys(ENHET_M)].forEach(name => {
    const inp = form.elements[name];
    if (inp && inp.addEventListener) inp.addEventListener("change", () => kollaEnhet(inp));
  });
  // Förankringsbedömningen ändras när grundvatten eller tankdjup ändras
  ["grundvatten_djup", "gv_hogsta_niva", "t1_inlopp_markytan", "t2_inlopp_markytan"].forEach(name => {
    const inp = form.elements[name];
    if (inp) inp.addEventListener("input", () => { renderKontroll(1); if (anl2Aktiv()) renderKontroll(2); });
  });
  ["baddLangd", "baddBredd"].forEach(id => document.getElementById(id).addEventListener("input", updateBaddYta));
  ["infilUk", "gvHogsta", "plattaHojd", "modulHojd"].forEach(id => document.getElementById(id).addEventListener("input", updateGvBerakning));
  form.elements.ub_uk_niva.addEventListener("input", updateGvBerakning);
  document.querySelectorAll('input[name="spridningssystem"], input[name="ub_finns"], input[name="gvror"]').forEach(r => r.addEventListener("change", updateGvBerakning));
  ["ub_langd", "ub_bredd"].forEach(n => form.elements[n].addEventListener("input", updateUbYta));
  // Förankringsbedömningen läser det uppmätta djupet i meter
  form.elements.gv_djup_cm.addEventListener("input", () => {
    const v = _num(form.elements.gv_djup_cm.value), m = form.elements.grundvatten_djup;
    m.value = v === null ? "" : String(Math.round(v) / 100);
    m.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

// ---------- Typ av mark: lista + "Annat" med egen text ----------
// Värdet sparas i <select name="typ_mark">. Egen text läggs in som ett eget alternativ,
// så att gamla intyg med fritext (t.ex. "lera") visas som de skrevs.
function setTypMark(form, value) {
  const sel = form.querySelector("#typMarkSel");
  const wrap = document.getElementById("typMarkAnnatWrap");
  const txt = document.getElementById("typMarkAnnat");
  if (!sel) return;
  sel.querySelectorAll("option[data-custom]").forEach(o => o.remove());
  value = (value || "").trim();
  const match = [...sel.options].find(o => !o.dataset.annat && o.value && o.value.toLowerCase() === value.toLowerCase());
  if (!value) { sel.value = ""; sel.selectedIndex = 0; wrap.classList.add("hidden"); txt.value = ""; return; }
  if (match) { sel.value = match.value; wrap.classList.add("hidden"); txt.value = ""; return; }
  const o = new Option(value, value); o.dataset.custom = "1";
  sel.insertBefore(o, sel.querySelector("option[data-annat]"));
  sel.value = value; txt.value = value; wrap.classList.remove("hidden");
}

function wireTypMark() {
  const form = document.getElementById("certForm");
  const sel = document.getElementById("typMarkSel");
  const wrap = document.getElementById("typMarkAnnatWrap");
  const txt = document.getElementById("typMarkAnnat");
  if (!sel) return;
  sel.addEventListener("change", () => {
    const opt = sel.options[sel.selectedIndex];
    if (opt && opt.dataset.annat) { wrap.classList.remove("hidden"); txt.focus(); }
    else if (opt && !opt.dataset.custom) { wrap.classList.add("hidden"); txt.value = ""; sel.querySelectorAll("option[data-custom]").forEach(o => o.remove()); }
  });
  txt.addEventListener("input", () => {
    const v = txt.value;
    sel.querySelectorAll("option[data-custom]").forEach(o => o.remove());
    if (!v.trim()) { sel.selectedIndex = [...sel.options].findIndex(o => o.dataset.annat); return; }
    const o = new Option(v.trim(), v.trim()); o.dataset.custom = "1";
    sel.insertBefore(o, sel.querySelector("option[data-annat]"));
    sel.value = v.trim();
    form.querySelector("#typMarkSel").closest(".field-group").classList.remove("missing");
  });
}

async function openEditor(id, clientId, auto) {
  autosparBas = null; // ingen autosparning medan formuläret fylls
  const form = document.getElementById("certForm");
  lasUppFormular(form);
  form.reset();
  setTimeout(updateGvBerakning, 0);
  setTypMark(form, "");
  // Dolda fält återställs inte av reset(), så töm dem uttryckligen
  form.querySelectorAll('input[type="hidden"]').forEach(h => { h.value = ""; });
  krockarVisade = false;
  renderKrockar();
  form.querySelectorAll(".missing").forEach(g => g.classList.remove("missing"));
  clearSig();
  sigCleared = false;
  currentPhotos = [];
  currentPendingPhotos = [];
  document.getElementById("gpsMapLink").classList.add("hidden");
  document.getElementById("gpsStatus").textContent = "";

  if (id) {
    const { data, error } = await sb.from("certificates").select("*").eq("id", id).single();
    if (error) { alert("Kunde inte hämta intyget: " + error.message); return; }
    currentCertificate = data;
    if (auto && data.locked_at) {
      taBortAutospar(auto.client_id); auto = null;
      alert("Intyget är låst, så de osparade ändringarna kan inte användas. Skapa en rättelse om något är fel.");
    }
    if (auto) Object.assign(data, { form_data: auto.form_data, signature_data: auto.signature_data });
    populateFormData(form, data.form_data || {});
    migrateOldFields(form, data.form_data || {});
    if (data.signature_data) drawSigFromDataUrl(data.signature_data);
    updateGpsStatus();
    document.getElementById("btnDeleteCertificate").classList.remove("hidden");

    const { data: photos } = await sb
      .from("certificate_photos")
      .select("*")
      .eq("certificate_id", id);
    currentPhotos = photos || [];
  } else if (clientId) {
    // Ej synkat intyg, öppnas från lokal kö
    const pending = await idbGetAll("pending_certificates");
    const rec = pending.find(p => p.client_id === clientId);
    if (!rec) { alert("Hittade inte det lokalt sparade intyget."); return; }
    if (auto) Object.assign(rec, { form_data: auto.form_data, signature_data: auto.signature_data });
    currentCertificate = { id: null, client_id: clientId, org_id: rec.org_id, form_data: rec.form_data, signature_data: rec.signature_data || null, status: rec.status || "utkast" };
    populateFormData(form, rec.form_data || {});
    migrateOldFields(form, rec.form_data || {});
    if (rec.signature_data) drawSigFromDataUrl(rec.signature_data);
    updateGpsStatus();
    document.getElementById("btnDeleteCertificate").classList.remove("hidden");
  } else {
    currentCertificate = {
      id: null,
      client_id: generateUUID(),
      org_id: currentOrgFilter || currentProfile.org_id,
      form_data: {},
      signature_data: null,
      status: "utkast",
    };
    document.getElementById("btnDeleteCertificate").classList.add("hidden");
    if (auto) {
      Object.assign(currentCertificate, { client_id: auto.client_id, org_id: auto.org_id, form_data: auto.form_data, signature_data: auto.signature_data });
      populateFormData(form, auto.form_data);
      migrateOldFields(form, auto.form_data);
      updateGpsStatus();
    } else restoreAnlaggning(form, {});
    if (!auto) { form.elements.form_version.value = "2"; updateGvBerakning(); }
    if (!auto) await prefillInstallator(form).catch(e => console.warn("Kunde inte förifylla installatör", e));
  }

  currentPendingPhotos = (await idbGetAll("pending_photos").catch(() => []))
    .filter(p => p.certificate_client_id === currentCertificate.client_id);

  document.getElementById("beslutFile").value = "";
  setBeslutStatus(form.elements.beslut_filnamn.value
    ? `Inläst: ${form.elements.beslut_filnamn.value}${form.elements.beslut_inlast.value ? " (" + form.elements.beslut_inlast.value.slice(0, 10) + ")" : ""}`
    : "Ladda upp kommunens beslut. Numren, handläggaren och villkoren läses in automatiskt.");
  document.getElementById("beslutView").classList.toggle("hidden", !form.elements.beslut_path.value);
  renderVillkor();
  updateKommunMail();
  resetGeneratedPdf();
  renderPhotoThumbnails();
  visaLas();
  showView("editor");
  // Nu syns rutan och har en storlek: ge canvasen rätt mått och rita sparad signatur
  sizeSigCanvas();
  if (currentCertificate.signature_data && !sigDirty && !sigCleared) drawSigFromDataUrl(currentCertificate.signature_data);
  window.scrollTo(0, 0);
  startaAutospar(auto);
  sakraPdf();
}

function collectFormData(form) {
  const data = {};
  const seen = new Set();
  [...form.elements].forEach(el => {
    if (!el.name || seen.has(el.name)) return;
    if (el.type === "checkbox") {
      data[el.name] = el.checked;
    } else if (el.type === "radio") {
      const checked = form.querySelector(`input[name="${el.name}"]:checked`);
      data[el.name] = checked ? checked.value : null;
      seen.add(el.name);
    } else {
      data[el.name] = el.value;
    }
  });
  return data;
}

function populateFormData(form, data) {
  Object.entries(data).forEach(([name, value]) => {
    const els = form.querySelectorAll(`[name="${CSS.escape(name)}"]`);
    if (!els.length) return;
    els.forEach(el => {
      if (el.type === "checkbox") {
        el.checked = !!value;
      } else if (el.type === "radio") {
        el.checked = (el.value === value);
      } else {
        el.value = value ?? "";
      }
    });
  });
}

async function saveCertificate(markDone) {
  if (arLast()) return;
  if (markDone && lasningFinns) {
    if (!currentSignatureData()) { alert("Skriv under intyget innan du låser det."); return; }
    if (!confirm("Intyget låses nu med datum och tid.\n\nDärefter kan varken svar, foton eller underskrift ändras. Blir något fel skapar du en rättelse, och då finns det låsta intyget kvar.\n\nVill du låsa intyget?")) return;
  }
  const form = document.getElementById("certForm");
  autospara(); // stängs sidan mitt i sparandet finns allt kvar
  const formData = collectFormData(form);

  if (!currentCertificate.client_id) currentCertificate.client_id = generateUUID();

  const payload = {
    client_id: currentCertificate.client_id,
    org_id: currentCertificate.org_id,
    created_by: currentProfile.id,
    status: markDone ? "klar" : (currentCertificate.status || "utkast"),
    fastighetsbeteckning: formData.fastighetsbeteckning || null,
    kommun: formData.kommun || null,
    installationsadress: formData.adress1_linje1 || null,
    anlaggningsdatum: formData.anlaggningsdatum || null,
    gps_lat: formData.gps_lat ? parseFloat(formData.gps_lat) : null,
    gps_lng: formData.gps_lng ? parseFloat(formData.gps_lng) : null,
    gps_accuracy_m: formData.gps_accuracy_m ? parseFloat(formData.gps_accuracy_m) : null,
    form_data: formData,
    signature_data: currentSignatureData(),
    updated_at: new Date().toISOString(),
  };

  if (markDone && lasningFinns) koaLasning(payload.client_id);

  if (navigator.onLine) {
    const { data, error } = await sb
      .from("certificates")
      .upsert(payload, { onConflict: "client_id" })
      .select()
      .single();

    if (arLasfel(error)) {
      taBortLasning(payload.client_id);
      await idbPut("pending_certificates", payload); // inget går förlorat: synken gör en rättelse av ändringarna
      taBortAutospar(payload.client_id);
      sigDirty = false;
      await syncPending();
      await goToDashboard();
      return;
    }
    if (error) {
      await idbPut("pending_certificates", payload);
      taBortAutospar(payload.client_id);
      alert("Kunde inte nå servern — intyget sparades lokalt på enheten och synkas automatiskt senare.");
      sigDirty = false;
      await updateSyncBadge();
      await goToDashboard();
      return;
    }

    currentCertificate = data;
    taBortAutospar(payload.client_id);
    await idbDelete("pending_certificates", payload.client_id).catch(() => {});
    sigDirty = false;
    await updateSyncBadge();
    if (markDone && lasningFinns) {
      const id = data.id;
      await syncPending(); // skickar upp ev. köade foton och låser sedan
      await openEditor(id);
      if (arLast()) alert("Intyget är låst. PDF:en till kommunen finns längst ner.");
      else alert("Intyget är sparat, men inte låst ännu. Det låses så snart alla foton är uppladdade.");
      return;
    }
    alert(markDone ? "Intyg markerat som klart och sparat." : "Sparat.");
    await goToDashboard();
    syncPending(); // synka ev. köade foton för detta intyg nu när det har ett server-id
  } else {
    await idbPut("pending_certificates", payload);
    taBortAutospar(payload.client_id);
    currentCertificate = { ...currentCertificate, ...payload };
    sigDirty = false;
    await updateSyncBadge();
    alert("Ingen uppkoppling — intyget sparades lokalt på enheten och synkas automatiskt när du har internet igen."
      + (markDone && lasningFinns ? " Då låses det också." : ""));
    await goToDashboard();
  }
}

async function saveDraftSilently() {
  const form = document.getElementById("certForm");
  const formData = collectFormData(form);
  if (!currentCertificate.client_id) currentCertificate.client_id = generateUUID();
  const payload = {
    client_id: currentCertificate.client_id,
    org_id: currentCertificate.org_id,
    created_by: currentProfile.id,
    fastighetsbeteckning: formData.fastighetsbeteckning || null,
    form_data: formData,
  };
  const { data, error } = await sb
    .from("certificates")
    .upsert(payload, { onConflict: "client_id" })
    .select()
    .single();
  if (error) throw error;
  taBortAutospar(data.client_id);
  currentCertificate = data;
  autosparBas = JSON.stringify([formData, data.signature_data || null]); // underskriften sparas inte här
}

async function onDeleteCertificate() {
  if (arLast()) return taBortLastIntyg();
  if (!confirm("Ta bort detta intyg permanent? Detta går inte att ångra.")) return;
  const beslutPath = document.getElementById("certForm").elements.beslut_path.value;
  if (beslutPath) sb.storage.from(PHOTO_BUCKET).remove([beslutPath]).catch(() => {});

  if (currentCertificate.id) {
    const { error } = await sb.from("certificates").delete().eq("id", currentCertificate.id);
    if (error) { alert("Kunde inte ta bort: " + error.message); return; }
  }
  if (currentCertificate.client_id) {
    taBortAutospar(currentCertificate.client_id);
    taBortLasning(currentCertificate.client_id);
    await idbDelete("pending_certificates", currentCertificate.client_id).catch(() => {});
    const pendingPhotos = await idbGetAll("pending_photos").catch(() => []);
    await Promise.all(
      pendingPhotos
        .filter(p => p.certificate_client_id === currentCertificate.client_id)
        .map(p => idbDelete("pending_photos", p.client_id))
    );
  }
  await updateSyncBadge();
  await goToDashboard();
}


// ==================================================================
// ANLÄGGNING: typ → fabrikat → modell och kontrollpunkter (katalog i anlaggningar.js)
// ==================================================================

function fillSelect(sel, items, placeholder, value) {
  sel.innerHTML = `<option value="">${placeholder}</option>` +
    items.map(i => `<option value="${i.key}">${escapeHtml(i.label)}</option>`).join("");
  sel.value = items.some(i => i.key === value) ? value : "";
}

// Delanläggning 1 använder de ursprungliga fältnamnen, så att gamla intyg fungerar som förut
const ANL_SLOT = {
  1: { typ: "anl_typ", fab: "anl_fabrikat", mod: "anl_modell", efter: "anl_efter", annat: "typ_anlaggning_annat",
       sammanf: "typ_anlaggning", kontroll: "kontroll_json", vatten: "anl1_vatten",
       list: "kontrollList", kalla: "kontrollKalla", fakta: "anlFakta", annatWrap: "anlAnnatWrap",
       ny: "sa_ny", nyWrap: "saNyWrap", katalog: "anlKatalog", bef: "bef_", befBlock: "befBlock" },
  2: { typ: "anl2_typ", fab: "anl2_fabrikat", mod: "anl2_modell", efter: "anl2_efter", annat: "anl2_annat",
       sammanf: "anl2_sammanf", kontroll: "kontroll2_json", vatten: "anl2_vatten",
       list: "kontrollList2", kalla: "kontrollKalla2", fakta: "anlFakta2", annatWrap: "anlAnnatWrap2",
       ny: "sa2_ny", nyWrap: "saNyWrap2", katalog: "anlKatalog2", bef: "bef2_", befBlock: "befBlock2" },
};
const _el = () => document.getElementById("certForm").elements;
const anl2Aktiv = () => _el().anl2_aktiv.value === "1";

// ---------- Befintlig slamavskiljare ----------
// Sluten tank har ingen slamavskiljare, så där gäller aldrig valet.
function harBefintlig(n = 1) {
  const S = ANL_SLOT[n], el = _el();
  return el[S.typ].value !== "sluten" && [SA_BEF, SA_BEF_EXTRA].includes(el[S.ny].value);
}
// Bara en befintlig tank följd av bädd: ingen ny tank att välja fabrikat och modell för.
// Vid minireningsverk är det verket som är nytt, så där behövs katalogen fortfarande.
function utanNyTank(n = 1) {
  const S = ANL_SLOT[n], el = _el();
  return harBefintlig(n) && el[S.ny].value === SA_BEF && ["", "sla"].includes(el[S.typ].value);
}

function updateBefintlig(n = 1) {
  const S = ANL_SLOT[n], el = _el();
  const visa = (id, on) => document.getElementById(id).classList.toggle("hidden", !on);
  if (!el[S.ny].value) el[S.ny].value = "Ny"; // äldre intyg saknar svaret eller hade "Ej aktuellt"
  visa(S.nyWrap, el[S.typ].value !== "sluten");
  visa(S.befBlock, harBefintlig(n));
  visa(S.befBlock + "Datum", el[S.bef + "tathet"].value === "Ja");
  visa(S.befBlock + "Extra", harBefintlig(n) && el[S.ny].value === SA_BEF_EXTRA);
  visa(S.katalog, !utanNyTank(n));
  // Frågorna om den nya tanken gäller hela intyget: göm dem bara om ingen delanläggning har en ny tank
  const nyTank = !utanNyTank(1) || (anl2Aktiv() && !utanNyTank(2));
  ["saVolymWrap", "saTrorWrap", "saTathetWrap"].forEach(id => visa(id, nyTank));
}

function befintligText(n = 1) {
  const S = ANL_SLOT[n], el = _el();
  const del = [el[S.bef + "fabrikat"].value.trim(), el[S.bef + "vatvolym"].value ? el[S.bef + "vatvolym"].value.replace(".", ",") + " m³" : ""].filter(Boolean);
  return "Befintlig slamavskiljare" + (del.length ? ` (${del.join(", ")})` : "");
}

function efterAlternativ(n) {
  const typ = _el()[ANL_SLOT[n].typ].value;
  const list = typ === "sluten" ? [EFTER_INGEN] : [...ANL_EFTERSTEG];
  if (n === 2 && typ !== "sluten") list.unshift(EFTER_GEMENSAM);
  return list;
}

function fillEfter(n, value) {
  const sel = _el()[ANL_SLOT[n].efter];
  const list = efterAlternativ(n);
  const v = value ?? sel.value;
  sel.innerHTML = '<option value="">Välj…</option>' + list.map(e => `<option>${escapeHtml(e)}</option>`).join("");
  sel.value = list.includes(v) ? v : (list.length === 1 ? list[0] : "");
}

function refreshAnlSelects(keepModell, n = 1) {
  const S = ANL_SLOT[n], el = _el();
  const typ = el[S.typ].value;
  const fabs = ANL_FABRIKAT.filter(f => !typ || f.typer.includes(typ))
    .sort((a, b) => (a.key === "annat") - (b.key === "annat") || a.label.localeCompare(b.label, "sv"));
  fillSelect(el[S.fab], fabs, "Välj fabrikat…", el[S.fab].value);
  const mods = anlModellerFor(el[S.fab].value, typ);
  fillSelect(el[S.mod], mods, el[S.fab].value ? "Välj modell…" : "Välj fabrikat först", keepModell || el[S.mod].value);
  if (mods.length === 1 && !el[S.mod].value) el[S.mod].value = mods[0].key;
  fillEfter(n);
  onAnlModellChanged(n);
}

function onAnlModellChanged(n = 1) {
  if (typeof n !== "number") n = 1;
  const S = ANL_SLOT[n], el = _el();
  const m = anlModell(el[S.fab].value, el[S.mod].value);
  updateBefintlig(n);
  const bara = utanNyTank(n);
  const annat = el[S.fab].value === "annat";
  document.getElementById(S.annatWrap).classList.toggle("hidden", !annat || bara);
  document.getElementById(S.fakta).textContent = m && m.fakta && !bara ? m.fakta : "";
  const fab = anlFabrikat(el[S.fab].value);
  const typLabel = el[S.typ].value === "sluten" ? "Sluten tank" : "";
  // Läsbar sammanfattning sparas också i ett eget fält, för listor och äldre vyer
  el[S.sammanf].value = annat ? ((typLabel ? typLabel + ", " : "") + (el[S.annat].value.trim() || "Annat"))
    : (m ? (m.label.startsWith(fab.label) || m.label.includes("BAGA") ? m.label : `${fab.label} ${m.label}`) : "");
  if (bara) el[S.sammanf].value = befintligText(n);
  else if (harBefintlig(n)) el[S.sammanf].value = [befintligText(n), el[S.sammanf].value].filter(Boolean).join(" + ");
  renderKontroll(n);
}

function restoreAnlaggning(form, data) {
  const el = form.elements;
  let typ = data.anl_typ || "", fab = data.anl_fabrikat || "", mod = data.anl_modell || "", efter = data.anl_efter || "";
  if (ANL_GAMLA_EFTERSTEG[efter]) efter = ANL_GAMLA_EFTERSTEG[efter];
  if (!fab && data.typ_anlaggning && ANL_GAMLA_TYPER[data.typ_anlaggning]) {
    const g = ANL_GAMLA_TYPER[data.typ_anlaggning];
    typ = g.typ; fab = g.fabrikat; mod = g.modell; efter = efter || g.efter || "";
  }
  const sätt = (n, t, f, m, e) => {
    const S = ANL_SLOT[n];
    fillSelect(el[S.typ], ANL_TYPER, "Välj typ…", t);
    el[S.fab].innerHTML = `<option value="${f}"></option>`; el[S.fab].value = f;
    fillEfter(n, e);
    refreshAnlSelects(m, n);
  };
  sätt(1, typ, fab, mod, efter);
  sätt(2, data.anl2_typ || "", data.anl2_fabrikat || "", data.anl2_modell || "", data.anl2_efter || "");
  visaAnl2(data.anl2_aktiv === "1");
  // Intyg från före delanläggningarna förutsatte WC och BDT till samma anläggning
  if ((data.anl_typ || data.typ_anlaggning) && !data.toalett) {
    el.toalett.value = "Vattentoalett (WC)";
    if (!el.anl1_vatten.value) el.anl1_vatten.value = "WC och BDT";
  }
  updateToalett();
}

function visaAnl2(on) {
  const el = _el();
  el.anl2_aktiv.value = on ? "1" : "";
  document.getElementById("anl2Block").classList.toggle("hidden", !on);
  document.getElementById("btnAnl2Add").classList.toggle("hidden", on);
  document.getElementById("anl1Rubrik").classList.toggle("hidden", !on);
  el.anl2_vatten.required = on;
  updateBefintlig(1);
  updateBefintlig(2);
}

// Torrtoalett/förbränning: ingen WC-anläggning, bara BDT
function updateToalett() {
  const el = _el();
  const ingenWc = !!el.toalett.value && !el.toalett.value.startsWith("Vattentoalett");
  document.getElementById("toalettInfo").classList.toggle("hidden", !ingenWc);
  if (ingenWc && !el.anl1_vatten.value) el.anl1_vatten.value = "BDT";
}

function wireAnlaggning() {
  const el = _el();
  [1, 2].forEach(n => {
    const S = ANL_SLOT[n];
    el[S.typ].addEventListener("change", () => refreshAnlSelects(undefined, n));
    el[S.fab].addEventListener("change", () => { el[S.mod].value = ""; refreshAnlSelects(undefined, n); });
    el[S.mod].addEventListener("change", () => onAnlModellChanged(n));
    el[S.efter].addEventListener("change", () => { renderKontroll(n); updateGvBerakning(); });
    el[S.annat].addEventListener("input", () => onAnlModellChanged(n));
    el[S.vatten].addEventListener("change", () => renderKontroll(n));
    el[S.ny].addEventListener("change", () => {
      if (harBefintlig(n) && !el[S.typ].value) { el[S.typ].value = "sla"; refreshAnlSelects(undefined, n); }
      else onAnlModellChanged(n);
      resetGeneratedPdf();
    });
    ["fabrikat", "vatvolym"].forEach(f => el[S.bef + f].addEventListener("input", () => onAnlModellChanged(n)));
    [...el[S.bef + "tathet"]].forEach(r => r.addEventListener("change", () => updateBefintlig(n)));
  });
  document.getElementById("certForm").addEventListener("change", () => { if (krockarVisade) renderKrockar(); });
  el.toalett.addEventListener("change", () => { updateToalett(); renderKontroll(1); renderKontroll(2); });
  document.getElementById("btnAnl2Add").onclick = () => {
    visaAnl2(true);
    if (!el.anl2_typ.options.length) { fillSelect(el.anl2_typ, ANL_TYPER, "Välj typ…", ""); refreshAnlSelects(undefined, 2); }
    resetGeneratedPdf();
  };
  document.getElementById("btnAnl2Remove").onclick = () => {
    if (!confirm("Ta bort delanläggning 2 och dess kontrollpunkter?")) return;
    ["anl2_typ", "anl2_fabrikat", "anl2_modell", "anl2_efter", "anl2_annat", "anl2_byggnad", "anl2_vatten", "anl2_sammanf", "kontroll2_json",
      "sa2_ny", "bef2_fabrikat", "bef2_vatvolym", "bef2_kammare", "bef2_alder", "bef2_tathet_datum"]
      .forEach(k => { if (el[k]) el[k].value = ""; });
    [...el.bef2_tathet].forEach(r => { r.checked = false; });
    refreshAnlSelects(undefined, 2);
    visaAnl2(false);
    resetGeneratedPdf();
  };
}

function currentKontrollpunkter(n = 1) {
  const S = ANL_SLOT[n], el = _el();
  if (n === 2 && !anl2Aktiv()) return [];
  const typ = el[S.typ].value;
  const m = anlModell(el[S.fab].value, el[S.mod].value);
  const bara = utanNyTank(n);
  if (!m && !bara) return [];
  const efterVal = el[S.efter].value;
  const efter = efterVal && ![EFTER_INGEN, EFTER_GEMENSAM, "Utsläpp direkt till dike"].includes(efterVal) ? KONTROLL_EFTERSTEG : [];
  if (bara) return [...KONTROLL_BEFINTLIG, ...efter];
  const befintlig = harBefintlig(n)
    ? [...KONTROLL_BEFINTLIG, ...(el[S.ny].value === SA_BEF_EXTRA ? KONTROLL_EXTRATANK : [])] : [];
  // Sluten tank: allmänna punkter om modellen inte har egna för sluten tank
  const egna = typ === "sluten" ? (m.typ === "sluten" ? [...KONTROLL_SLUTEN_BAS, ...m.kontroll] : KONTROLL_SLUTEN) : m.kontroll;
  const gemensam = KONTROLL_GEMENSAM.filter(k => !(m.utan || []).includes(k.id));
  return [...gemensam, ...egna, ...befintlig, ...efter];
}

// ---------- Förankring: får inte vara "Ej aktuellt" när grundvattnet kan nå tanken ----------
// Grundvattnets djup tas från högsta grundvattennivå (om ifylld), annars det uppmätta djupet.
// Tankbotten = inloppets djup under mark (Tank n) + inloppets höjd över botten (ur katalogen).
function forankringsBedomning(n = 1) {
  const S = ANL_SLOT[n], el = _el();
  const m = anlModell(el[S.fab].value, el[S.mod].value);
  const hogsta = _num(el.gv_hogsta_niva && el.gv_hogsta_niva.value);
  const uppmatt = _num(el.grundvatten_djup.value);
  const gvDjup = hogsta !== null ? -hogsta : (uppmatt !== null ? uppmatt * 100 : null); // cm under mark
  if (gvDjup === null) return null;
  const inlopp = _num((el[`t${n}_inlopp_markytan`] || {}).value);
  const kalla = hogsta !== null ? "högsta grundvattennivå" : "uppmätt grundvatten";
  if (inlopp !== null && m && m.inlopp_mm) {
    const botten = inlopp + m.inlopp_mm / 10;
    const over = Math.round((botten - gvDjup) * 10); // mm grundvatten över tankbotten
    const krav = over > (m.sjalv_mm || 0);
    const overGrans = !!m.gv_max_mm && over > m.gv_max_mm;
    let text = over > 0
      ? `Grundvattnet (${kalla}) kan stå ca ${over} mm över tankbotten.`
      : `Grundvattnet (${kalla}) ligger under tankbotten.`;
    if (krav) text += " Förankring krävs.";
    else if (over > 0 && m.sjalv_mm) text += ` Tanken är självförankrande upp till ${m.sjalv_mm} mm.`;
    if (overGrans) text += ` Det är över tillverkarens gräns på ${m.gv_max_mm} mm – dränera eller kontakta tillverkaren och handläggaren.`;
    return { krav, overGrans, text };
  }
  // Tankens djup okänt: räkna försiktigt med att grundvatten inom 2 m kan nå tanken
  const krav = gvDjup < 200;
  return { krav, overGrans: false, text: krav
    ? `Grundvattnet (${kalla}) ligger ${_fmt(gvDjup / 100, 2)} m under mark och kan nå tanken – förankring krävs. Fyll i "Inlopp från markytan" för Tank ${n} för en exakt bedömning.`
    : "" };
}

function getKontrollState(n = 1) {
  try { return JSON.parse(_el()[ANL_SLOT[n].kontroll].value || "{}"); }
  catch { return {}; }
}

function setKontrollState(id, val, n = 1) {
  const el = _el();
  const st = getKontrollState(n);
  if (val) st[id] = val; else delete st[id];
  el[ANL_SLOT[n].kontroll].value = JSON.stringify(st);
  resetGeneratedPdf();
}

function renderKontroll(n = 1) {
  updateBaddar();
  if (typeof n !== "number") n = 1;
  const S = ANL_SLOT[n], el = _el();
  const box = document.getElementById(S.list);
  const m = anlModell(el[S.fab].value, el[S.mod].value);
  const slutenAllman = el[S.typ].value === "sluten" && m && m.typ !== "sluten";
  document.getElementById(S.kalla).textContent = utanNyTank(n)
    ? "Befintlig slamavskiljare återanvänds. Entreprenören intygar bara det som är sett och utfört vid inkopplingen, inte tankens täthet eller invändiga skick."
    : m ? `Källa: ${slutenAllman ? "Allmänna kontrollpunkter för sluten tank – följ även tillverkarens anvisning" : m.kalla}` : "";
  const list = currentKontrollpunkter(n);
  if (!list.length) {
    box.innerHTML = '<p class="hint">Välj typ, fabrikat och modell så visas kontrollpunkterna här.</p>';
    return;
  }
  const st = getKontrollState(n);
  const fb = forankringsBedomning(n);
  box.innerHTML = "";
  list.forEach(k => {
    const row = document.createElement("div");
    row.className = "kontroll-row";
    const lasForankring = /forankring/.test(k.id) && fb && fb.krav;
    if (lasForankring && st[k.id] === "na") { delete st[k.id]; _el()[S.kontroll].value = JSON.stringify(st); }
    row.innerHTML = `<label class="kontroll-ok"><input type="checkbox" ${st[k.id] === "ok" ? "checked" : ""}> <span>${escapeHtml(k.text)}</span></label>` +
      (k.cond ? `<label class="kontroll-na"><input type="checkbox" ${st[k.id] === "na" ? "checked" : ""}> Ej aktuellt</label>` : "");
    const [ok, na] = row.querySelectorAll("input");
    if (/forankring/.test(k.id) && fb && fb.text) {
      const note = document.createElement("p");
      note.className = "kontroll-note" + (fb.overGrans ? " fel" : fb.krav ? " varning" : "");
      note.textContent = fb.text;
      row.appendChild(note);
    }
    if (lasForankring && na) { na.checked = false; na.disabled = true; na.parentElement.title = "Grundvattnet kan nå tanken"; }
    ok.onchange = () => { if (ok.checked && na) na.checked = false; setKontrollState(k.id, ok.checked ? "ok" : (na && na.checked ? "na" : ""), n); };
    if (na) na.onchange = () => { if (na.checked) ok.checked = false; setKontrollState(k.id, na.checked ? "na" : (ok.checked ? "ok" : ""), n); };
    box.appendChild(row);
  });
}

// ==================================================================
// TILLSTÅNDSBESLUT, VILLKOR OCH MEJL TILL KOMMUNEN
// ==================================================================

// Kända adresser dit utförandeintyg ska skickas. Läses annars ur beslutet.
const KOMMUN_EPOST = {
  "umeå": "miljoochhalsoskydd@umea.se",
};
const PDFJS_VERSION = "4.10.38";
let pdfjsLib = null;

function setBeslutStatus(msg, isError) {
  const el = document.getElementById("beslutStatus");
  el.textContent = msg;
  el.style.color = isError ? "var(--danger)" : "";
}

async function loadPdfJs() {
  if (pdfjsLib) return pdfjsLib;
  const base = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/`;
  pdfjsLib = await import(base + "pdf.min.mjs");
  pdfjsLib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
  return pdfjsLib;
}

async function pdfToLines(file) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  return beslutLinesFromPdf(doc);
}

async function handleBeslutUpload(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const form = document.getElementById("certForm");
  setBeslutStatus("Läser beslutet…");

  let saveNote = "";
  // Sparar en kopia av beslutet, så att det går att visa vilket beslut intyget bygger på.
  // Görs först när vi vet att beslutet gäller rätt fastighet.
  const sparaKopia = async () => {
    try {
      await uploadBeslutFile(file);
    } catch (e) {
      console.error(e);
      form.elements.beslut_path.value = "";
      saveNote = " Beslutet kunde inte sparas (kräver nät) – ladda upp det igen innan intyget markeras klart.";
    }
  };

  let parsed;
  try {
    parsed = parseBeslutLines(await pdfToLines(file));
  } catch (e) {
    console.error(e);
    setBeslutStatus(navigator.onLine
      ? "Kunde inte läsa PDF:en. Fyll i numren och bocka i rutan om villkoren för hand."
      : "Inläsningen kräver internet. Fyll i numren för hand, eller ladda upp igen när du har täckning.", true);
    await sparaKopia();
    form.elements.beslut_filnamn.value = file.name;
    showManualVillkor(true);
    return;
  }

  const el = form.elements;
  // Fastigheten i beslutet måste stämma med intyget – annars skickas fel kombination till kommunen
  let fastighetFel = false;
  if (parsed.fastighet && el.fastighetsbeteckning.value && norm(parsed.fastighet) !== norm(el.fastighetsbeteckning.value)) {
    if (confirm(`Beslutet gäller ${parsed.fastighet}, men intyget har fastigheten ${el.fastighetsbeteckning.value}.\n\n` +
        `Tryck OK om beslutet är rätt – då byts fastighet, ägare och adresser i intyget till beslutets.\n` +
        `Tryck Avbryt om du har laddat upp fel beslut.`)) {
      el.fastighetsbeteckning.value = "";
    } else {
      input.value = "";
      setBeslutStatus(`Fel beslut? ${file.name} gäller ${parsed.fastighet}, inte ${el.fastighetsbeteckning.value}. Ladda upp beslutet för rätt fastighet.`, true);
      return;
    }
  }
  await sparaKopia();
  // Ett nytt beslut (annat beslutsnummer än förut) skriver över allt det fyller i.
  // Laddas samma beslut upp igen fylls bara tomma fält, så egna rättelser ligger kvar.
  const nyttBeslut = !!parsed.beslutsnr && norm(parsed.beslutsnr) !== norm(el.tillstandsnr.value);
  const satt = (name, v) => { if (v && el[name] && (nyttBeslut || !el[name].value.trim())) el[name].value = v; };
  if (parsed.arendenr) el.arendenr.value = parsed.arendenr;
  if (parsed.beslutsnr) el.tillstandsnr.value = parsed.beslutsnr;
  if (parsed.beslutsdatum) el.beslutsdatum.value = parsed.beslutsdatum;
  satt("handlaggare", parsed.handlaggare);
  satt("kommun", parsed.kommun);
  satt("kommun_epost", parsed.kommun_epost || KOMMUN_EPOST[(parsed.kommun || el.kommun.value || "").trim().toLowerCase()] || "");
  satt("fastighetsbeteckning", parsed.fastighet);

  // Fastighetsägare och adresser. Adress 1 = där avloppet ligger, Adress 2 = ägarens bostadsadress om den är en annan.
  const ag = parsed.agare || {}, fa = parsed.fastighetsadress || {};
  satt("fastighetsagare", ag.namn);
  if (fa.linje1) {
    satt("adress1_linje1", fa.linje1); satt("adress1_postnr", fa.postnr); satt("adress1_stad", fa.stad);
  }
  const annanBostad = ag.linje1 && (!fa.linje1 || norm(ag.linje1) !== norm(fa.linje1));
  if (annanBostad) {
    satt("adress2_linje1", ag.linje1); satt("adress2_postnr", ag.postnr); satt("adress2_stad", ag.stad);
  }
  else if (nyttBeslut) {
    ["adress2_linje1", "adress2_linje2", "adress2_postnr", "adress2_stad"].forEach(n => { if (el[n]) el[n].value = ""; });
  }
  // Sluten tank och/eller separat BDT: förbered delanläggningarna om inget är valt än
  const fs = parsed.forslag || {};
  const forslagNotes = [];
  if (fs.slutenTank && !el.anl_typ.value) {
    fillSelect(el.anl_typ, ANL_TYPER, "Välj typ…", "sluten");
    refreshAnlSelects(undefined, 1);
    if (!el.anl1_vatten.value) el.anl1_vatten.value = "WC";
    if (!el.toalett.value) el.toalett.value = "Vattentoalett (WC)";
    if (fs.bdt && !anl2Aktiv()) {
      visaAnl2(true);
      fillSelect(el.anl2_typ, ANL_TYPER, "Välj typ…", "sla");
      refreshAnlSelects(undefined, 2);
      el.anl2_vatten.value = "BDT";
    }
    forslagNotes.push(fs.bdt
      ? "Beslutet gäller sluten tank för WC och en anläggning för BDT – två delanläggningar är förberedda under Anläggning."
      : "Beslutet gäller sluten tank – typen är förvald under Anläggning.");
  }
  // Befintlig slamavskiljare som återanvänds: förvälj, men skriv aldrig över ett eget val
  if (fs.befintligSa) {
    const n = fs.slutenTank && anl2Aktiv() ? 2 : 1;
    const S = ANL_SLOT[n];
    if (["", "sla"].includes(el[S.typ].value) && (harBefintlig(n) || !el[S.fab].value)) {
      if (!harBefintlig(n)) {
        fillSelect(el[S.typ], ANL_TYPER, "Välj typ…", "sla");
        el[S.ny].value = fs.befintligSa.extratank ? SA_BEF_EXTRA : SA_BEF;
      }
      if (fs.befintligSa.vatvolym && !el[S.bef + "vatvolym"].value) el[S.bef + "vatvolym"].value = fs.befintligSa.vatvolym;
      if (fs.befintligSa.fabrikat && !el[S.bef + "fabrikat"].value.trim()) el[S.bef + "fabrikat"].value = fs.befintligSa.fabrikat;
      refreshAnlSelects(undefined, n);
      forslagNotes.push("Beslutet gäller en befintlig slamavskiljare – det är förvalt under Anläggning. Kontrollera uppgifterna och svara på om du har sett täthetskontrollen.");
    }
  }
  const adressSaknas = !el.adress1_linje1.value.trim() || !el.adress1_postnr.value.trim() || !el.adress1_stad.value.trim();

  // Behåll redan avbockade villkor om samma beslut laddas upp igen
  const old = getVillkor();
  parsed.villkor.forEach(v => {
    const prev = old.find(o => o.nr === v.nr && o.text === v.text);
    if (prev) v.ok = prev.ok;
  });
  el.villkor_json.value = JSON.stringify(parsed.villkor);
  el.beslut_fakta_json.value = JSON.stringify(parsed.fakta || {});
  el.beslut_filnamn.value = file.name;
  el.beslut_inlast.value = new Date().toISOString();

  const nAnl = parsed.villkor.filter(v => v.grupp === "anlaggande" && !isInlamningsVillkor(v) && !isInfoVillkor(v)).length;
  const nDrift = parsed.villkor.filter(v => v.grupp === "drift").length;
  const missing = [];
  if (!parsed.arendenr) missing.push("ärendenummer");
  if (!parsed.beslutsnr) missing.push("beslutsnummer");
  if (!nAnl) missing.push("villkor");
  const notes = (parsed.varningar || []).filter(w => !/Hittade inga villkor/.test(w));
  notes.push(...forslagNotes);
  const okMsg = `Inläst och sparat: ${file.name}. Ärende ${parsed.arendenr}, beslut ${parsed.beslutsnr}. ` +
    `${nAnl} villkor gäller utförandet${nDrift ? `, ${nDrift} gäller fastighetsägaren` : ""}.`;
  if (adressSaknas) notes.push(annanBostad && !fa.linje1
    ? "Fastighetens adress står inte i beslutet – fyll i Adress 1 (där avloppet ligger)."
    : "Fyll i det som saknas i Adress 1 (postnummer och ort står inte alltid i beslutet).");
  setBeslutStatus((missing.length
    ? `Inläst: ${file.name}. Hittade inte ${missing.join(", ")}. Fyll i det för hand. Känner verktyget inte igen beslutet, skicka det gärna till info@avloppinorr.se så lägger vi till kommunen.`
    : okMsg) + (notes.length ? " " + notes.join(" ") : "") + saveNote,
    missing.length > 0 || !!saveNote);
  renderVillkor();
  updateKommunMail();
  updateGvBerakning();
}

// Villkor om att själva utförandeintyget ska lämnas in kan inte vara uppfyllt
// innan intyget har skickats, så det bockas inte av utan visas som information.
function isInlamningsVillkor(v) {
  return !v.info && /utförandeintyg|entreprenörsrapport/i.test(v.text || "");
}

// Information ur beslutstexten (t.ex. att mindre ändringar får beskrivas i intyget,
// eller vilka foton kommunen vill ha). Visas men bockas inte av.
function isInfoVillkor(v) {
  return !!v.info;
}

function norm(s) { return (s || "").toUpperCase().replace(/\s+/g, " ").trim(); }

function getVillkor() {
  try { return JSON.parse(document.getElementById("certForm").elements.villkor_json.value || "[]"); }
  catch { return []; }
}

function showManualVillkor(show) {
  document.getElementById("villkorManualWrap").classList.toggle("hidden", !show);
}

function renderVillkor() {
  const form = document.getElementById("certForm");
  const villkor = getVillkor();
  const anl = villkor.filter(v => v.grupp === "anlaggande");
  const drift = villkor.filter(v => v.grupp === "drift");

  const box = document.getElementById("villkorAnlaggande");
  box.innerHTML = anl.length ? "" : '<p class="hint">Ladda upp tillståndsbeslutet så visas villkoren här.</p>';
  anl.forEach(v => {
    if (isInfoVillkor(v)) {
      const info = document.createElement("div");
      info.className = "villkor-auto";
      info.innerHTML = `<span class="villkor-auto-mark">ℹ</span> <span><b>${escapeHtml(String(v.nr))}.</b> ${escapeHtml(v.text)}<br><em>Ur beslutstexten – att känna till, inget att bocka av.</em></span>`;
      box.appendChild(info);
      return;
    }
    if (isInlamningsVillkor(v)) {
      const info = document.createElement("div");
      info.className = "villkor-auto";
      info.innerHTML = `<span class="villkor-auto-mark">✉</span> <span><b>${escapeHtml(String(v.nr))}.</b> ${escapeHtml(v.text)}<br><em>Uppfylls när du skickar intyget till kommunen.</em></span>`;
      box.appendChild(info);
      return;
    }
    const label = document.createElement("label");
    const kalla = v.kalla === "beslutstext" ? ' <em class="hint">(ur beslutstexten, inte villkorslistan)</em>' : "";
    label.innerHTML = `<input type="checkbox" ${v.ok ? "checked" : ""}> <span><b>${escapeHtml(String(v.nr))}.</b> ${escapeHtml(v.text)}${kalla}</span>`;
    label.querySelector("input").onchange = (e) => {
      const all = getVillkor();
      const t = all.find(x => x.nr === v.nr && x.grupp === v.grupp);
      if (t) t.ok = e.target.checked;
      form.elements.villkor_json.value = JSON.stringify(all);
    };
    box.appendChild(label);
  });

  document.getElementById("villkorDrift").innerHTML =
    drift.map(v => `<li><b>${escapeHtml(String(v.nr))}.</b> ${escapeHtml(v.text)}</li>`).join("");
  document.getElementById("villkorDriftWrap").classList.toggle("hidden", !drift.length);

  // Den manuella rutan visas bara när beslut finns men villkoren inte gick att läsa in,
  // eller när den redan är ikryssad sedan tidigare
  const manualChecked = form.elements.villkor_last_manuellt.checked;
  showManualVillkor(manualChecked || (!anl.length && !!form.elements.beslut_filnamn.value));
}

// Äldre intyg hade bara "Tillståndsnr"; det fältet används nu som beslutsnummer.
// Saknas kommunens e-post fylls den i från listan över kända kommuner.
function migrateOldFields(form, data) {
  const el = form.elements;
  migrateBaddMatt(el);
  updateGvBerakning();
  setTypMark(form, (data || {}).typ_mark);
  restoreAnlaggning(form, data || {});
  uppgraderaUtkast(el);
  updateGvBerakning();
  if (!el.kommun_epost.value) {
    el.kommun_epost.value = KOMMUN_EPOST[(el.kommun.value || "").trim().toLowerCase()] || "";
  }
}

function refString() {
  const el = document.getElementById("certForm").elements;
  const parts = [];
  if (el.arendenr.value.trim()) parts.push(`Ärende ${el.arendenr.value.trim()}`);
  if (el.tillstandsnr.value.trim()) parts.push(`Beslut ${el.tillstandsnr.value.trim()}`);
  if (el.fastighetsbeteckning.value.trim()) parts.push(el.fastighetsbeteckning.value.trim());
  return parts.join(" – ");
}

function updateKommunMail() {
  const el = document.getElementById("certForm").elements;
  const ref = refString();
  document.getElementById("printRef").textContent = ref ? "Utförandeintyg – " + ref : "";

  const to = (el.kommun_epost.value || KOMMUN_EPOST[(el.kommun.value || "").trim().toLowerCase()] || "").trim();
  const ready = to && el.arendenr.value.trim() && el.tillstandsnr.value.trim();
  const btn = document.getElementById("btnMailKommun");
  const preview = document.getElementById("kommunMailPreview");
  btn.classList.toggle("disabled", !ready);

  if (!ready) {
    btn.href = "#";
    preview.textContent = "";
    return;
  }

  const subject = `Utförandeintyg – ${ref}`;
  const body = kommunMailBody();
  btn.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  preview.textContent = `Till: ${to} · Ärende: ${subject}`;
}

function kommunMailBody() {
  const el = document.getElementById("certForm").elements;
  const namn = [el.fornamn.value, el.efternamn.value].filter(Boolean).join(" ");
  return [
    "Hej,",
    "",
    `Här kommer utförandeintyg med fotodokumentation för ${el.fastighetsbeteckning.value || "fastigheten"}.`,
    `Ärendenummer: ${el.arendenr.value.trim()}`,
    `Beslutsnummer: ${el.tillstandsnr.value.trim()}`,
    el.anlaggningsdatum.value ? `Anläggningen färdigställd: ${el.anlaggningsdatum.value}` : "",
    "",
    "Intyget bifogas som PDF.",
    "",
    "Med vänlig hälsning",
    namn,
    el.firma.value,
    el.telefon.value,
  ].filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}

// ---------- Svar som krockar med varandra eller med beslutet ----------
// Stoppar inte för gott: entreprenören rättar svaret eller förklarar det, och förklaringen
// skrivs ut i intyget. Bara säkra krockar tas med, annars slutar man läsa dem.
function _json(v) { try { return JSON.parse(v || "{}") || {}; } catch { return {}; } }

// Bäddytor som villkoren kräver, t.ex. "en modulmarkbädd på minst 24 m²". Högstmått och "per m²" räknas inte.
function kravdaBaddytor(villkor) {
  const ytor = []; // största först, och samma yta nämnd två gånger räknas som en bädd
  villkor.forEach(v => {
    for (const m of v.text.matchAll(/(?:bädd|infiltration)([^.;•]{0,70}?)(\d+(?:[.,]\d+)?)\s*(?:m[²2]|kvm|kvadratmeter)(?!\s*(?:per|\/)|\d)/gi)) {
      if (!/högst|max|liter|avstånd/i.test(m[1])) ytor.push({ yta: parseFloat(m[2].replace(",", ".")), v });
    }
  });
  return ytor.sort((a, b) => b.yta - a.yta).filter((y, i, alla) => !i || alla[i - 1].yta !== y.yta);
}

// En förklaring måste bestå av ord, inte bara frågetecken eller streck
const arForklaring = t => (String(t || "").match(/\p{L}/gu) || []).length >= 3;

function findKrockar() {
  const el = _el(), ut = [];
  const fakta = _json(el.beslut_fakta_json.value);
  const v = getVillkor().filter(x => x.grupp === "anlaggande" && x.ok);
  const uppfyllt = typ => v.find(x => x.typ === typ);
  const nr = x => (x ? `, men villkor ${x.nr} är markerat som uppfyllt` : "");
  const add = (id, text, falt = []) => ut.push({ id, text, falt }); // falt = frågorna som krockar

  if (el.ror_fackmannamassigt.value === "Nej") add("ror", "Rörledningarna är inte fackmannamässigt lagda" + nr(uppfyllt("fackmanna")));
  const vent = uppfyllt("ventilation");
  if (el.ventilation_verifierad.value === "Nej" && vent) add("ventilation", "Ventilationen är inte verifierad" + nr(vent));
  const ejTak = [1, 2, 3].filter(n => el[`t${n}_ventilerad`].value === "Nej");
  if (el.sa_luftning.value === "Över tak" && ejTak.length)
    add("luftning", `Tank ${ejTak.join(" och ")}: "Tilloppsledning ventilerad över tak" är Nej, men "Luftning av slamavskiljare/reningsverk" är Över tak`,
      [...ejTak.map(n => [`t${n}_ventilerad`, `Tank ${n}`]), ["sa_luftning", "Luftning"]]);

  const larm = v.find(x => x.typ === "larm" && /pump/i.test(x.text));
  const ingenPump = /^Ingen pump/.test(el.pump_placering.value);
  if (ingenPump && fakta.pump) add("pump", "Ingen pump är angiven, men enligt beslutet ska vattnet pumpas");
  if (el.pump_placering.value && !ingenPump && el.pump_larm.value === "Nej") add("pumplarm", "Pumpen saknar larm" + nr(larm));

  const vatten = [1, ...(anl2Aktiv() ? [2] : [])].map(n => el[ANL_SLOT[n].vatten].value).filter(Boolean);
  const harWc = vatten.some(x => /WC/.test(x));
  if (vatten.length && fakta.wc === true && !harWc) add("wc", "Beslutet gäller även toalettvatten, men intyget anger bara BDT");
  if (vatten.length && fakta.wc === false && harWc) add("wc", "Beslutet gäller bara BDT-vatten, men intyget anger WC");

  const ny = !gammaltFormular(), typ = baddTyp(), harUb = !faltDolt("ub_langd");
  const matt = (n, m) => { const x = _num(el[n].value), y = _num(el[m].value); return !faltDolt(n) && x > 0 && y > 0 ? x * y : null; };
  const yta1 = matt("badd_langd", "badd_bredd"), yta2 = matt("ub_langd", "ub_bredd");
  const anlVillkor = getVillkor().filter(x => x.grupp === "anlaggande");
  const krav = kravdaBaddytor(anlVillkor), ok = x => (x.v.ok ? " och är markerat som uppfyllt" : "");
  const huvud = faltDolt("badd_langd") ? yta2 : yta1; // bara utsläppsbädd: den är huvudbädden
  const falt = faltDolt("badd_langd") ? [["ub_langd", "Utsläppsbäddens mått"]] : [["badd_langd", "Bäddens mått"]];
  if (huvud !== null && fakta.yta) {
    if (huvud < fakta.yta * 0.9) add("yta", `Bädden är ${_fmt(huvud)} m², men beslutet anger ${_fmt(fakta.yta)} m²`, falt);
  } else if (huvud !== null && krav.length && huvud < krav[0].yta - 0.05) {
    const alla = ny ? _fmt(krav[0].yta) : krav.map(k => _fmt(k.yta)).join(" och ");
    add("yta", `Bädden är ${_fmt(huvud)} m², men villkor ${krav[0].v.nr} kräver ${alla} m²${ok(krav[0])}`, falt);
  }
  const huv = anlVillkor.find(x => x.ok && /spridarrör[^.;•]{0,60}luftningsrör/i.test(x.text));
  if (huv && [1, 2].some(n => currentKontrollpunkter(n).some(k => k.id === "e_luftning") && getKontrollState(n).e_luftning === "na"))
    add("luftningsror", `Luftningsrör på spridarrören är markerat som ej aktuellt, men villkor ${huv.nr} kräver det och är markerat som uppfyllt`);
  if (ny) {
    if (yta1 !== null && yta2 !== null && krav.length > 1 && yta2 < krav[1].yta - 0.05)
      add("yta2", `Utsläppsbädden är ${_fmt(yta2)} m², men villkor ${krav[1].v.nr} kräver ${_fmt(krav[1].yta)} m²${ok(krav[1])}`, [["ub_langd", "Utsläppsbäddens mått"]]);

    // Vilken sorts bädd beslutet beskriver
    const utf = anlVillkor.filter(x => x.typ === "utformning"), namner = re => utf.find(x => re.test(x.text));
    const mb = namner(/markbädd/i), inf = namner(/infiltration(?!srör)/i), ubv = namner(/utsläppsbädd/i);
    if (typ === "Infiltration" && mb && !inf) add("baddtyp", `Infiltration är vald, men villkor ${mb.nr} säger markbädd`, [["anl_efter", "Efterföljande rening"]]);
    if (typ === "Markbädd" && inf && !mb) add("baddtyp", `Markbädd är vald, men villkor ${inf.nr} säger infiltration`, [["anl_efter", "Efterföljande rening"]]);
    if (typ && !harUb && el.ub_finns.value !== "Ja" && (typ === "Infiltration" || el.ub_finns.value === "Nej") && (ubv || (typ !== "Infiltration" && krav.length > 1)))
      add("ub", ubv ? `Ingen utsläppsbädd är angiven, men villkor ${ubv.nr} nämner en` : `Ingen utsläppsbädd är angiven, men beslutet kräver två bäddar (${krav.map(k => _fmt(k.yta)).join(" och ")} m²)`,
        faltDolt("ub_finns") ? [["anl_efter", "Efterföljande rening"]] : [["ub_finns", "Utsläppsbädd"]]);

    // Ledningen ska ligga i spridningslagret, eller ovanpå modulerna
    const led = _num(el.spridning_mark.value), uk = _num(el.infil_uk_niva.value), sys = el.spridningssystem.value;
    if (!faltDolt("spridning_mark") && led !== null && uk !== null && sys) {
      const mod = sys.startsWith("Moduler"), h = mod ? null : _num(el.spridningslager_hojd.value);
      const min = uk + (mod ? (_num(el.modul_hojd.value) ?? 0) + (sys === "Moduler på spridarplattor" ? _num(el.platta_hojd.value) ?? 0 : 0) : 0);
      const text = led < min ? `under ${mod ? "modulernas överkant" : "spridningslagrets underkant"} (${_fmt(min, 0)} cm)` : h !== null && led > min + h ? `ovanför spridningslagret (${_fmt(min, 0)} till ${_fmt(min + h, 0)} cm)` : "";
      if (text) add("ledning", `Spridningsledningarna ligger på ${_fmt(led, 0)} cm, vilket är ${text}`, [["spridning_mark", "Spridningsledningar"], ["infil_uk_niva", "Underkant"]]);
    }
  }

  if (el.utf_avviker.checked && el.utf_enligt_beslut.checked && el.utf_enligt_tillverkare.checked && el.utf_placering.checked)
    add("avviker", "Anläggningen är markerad som helt enligt beslut, tillverkare och situationsplan, men också som att den avviker", [["utf_avviker", "Utförande"]]);

  const avst = faltDolt("spridning_hojd") ? null : _num(el.spridning_hojd.value), gv = uppfyllt("gv_avstand");
  if (avst !== null && avst < 100 && gv && /minst (?:1|en) meter/i.test(gv.text))
    add("gv", `Avståndet till högsta grundvattennivå är ${_fmt(avst, 0)} cm${nr(gv)}`);

  if (avst !== null && avst <= 0 && !ut.some(k => k.id === "gv"))
    add("gvbadd", `Bäddens botten ligger ${avst < 0 ? `${_fmt(-avst, 0)} cm under` : "i nivå med"} högsta grundvattennivå`, [["gv_hogsta_niva", "Högsta grundvattennivå"]]);

  // Tanken mot grundvattnet, och förankringen som är ibockad mot den som är angiven
  [1, ...(anl2Aktiv() ? [2] : [])].filter(n => !utanNyTank(n)).forEach(n => {
    const S = ANL_SLOT[n], m = anlModell(el[S.fab].value, el[S.mod].value), fb = forankringsBedomning(n);
    if (fb && fb.overGrans)
      add(`gvtank${n}`, `Tank ${n}: grundvattnet kan stå högre än tillverkarens gräns, ${m.gv_max_mm} mm över tankens botten`,
        [["gv_hogsta_niva", "Högsta grundvattennivå"], [`t${n}_inlopp_markytan`, `Tank ${n}, inlopp från markytan`]]);
    const st = getKontrollState(n), punkt = currentKontrollpunkter(n).find(k => /forankring/.test(k.id) && st[k.id] === "ok");
    const annan = ["gjuten_platta", "balkar", "jordankare", "annat_cb"].some(x => el[`t${n}_${x}`].checked);
    if (punkt && /förankringsplattor/.test(punkt.text) && !/duk/.test(punkt.text) && el[`t${n}_textilsvepning`].checked && !annan)
      add(`forankring${n}`, `Tank ${n}: förankringsplattor är avbockade enligt anvisningen, men förankringen är angiven som textilsvepning`, [[`t${n}_textilsvepning`, `Tank ${n}, förankring`]]);
  });

  const dag = { b: el.beslutsdatum.value, a: el.anlaggningsdatum.value, i: el.bruksdatum.value };
  if (dag.b && dag.a && dag.a < dag.b) add("datum", `Anläggningen är utförd ${dag.a}, före beslutet ${dag.b}`, [["anlaggningsdatum", "Anläggningsdatum"], ["beslutsdatum", "Beslutsdatum"]]);
  if (dag.a && dag.i && dag.i < dag.a) add("bruksdatum", `Anläggningen togs i bruk ${dag.i}, före anläggningsdatum ${dag.a}`, [["bruksdatum", "Bruksdatum"]]);

  if (!el.gps_lat.value.trim() || !el.gps_lng.value.trim()) add("gps", "GPS-position för anläggningen saknas");
  return ut;
}

// Visas först när man försöker bli klar, och följer sedan svaren medan man rättar
let krockarVisade = false;
function renderKrockar() {
  const el = _el(), wrap = document.getElementById("krockWrap"), box = document.getElementById("krockList");
  const lista = krockarVisade ? findKrockar() : [];
  wrap.classList.toggle("hidden", !lista.length);
  if (!lista.length) wrap.classList.remove("missing");
  const nyckel = JSON.stringify(lista);
  if (box.dataset.nyckel === nyckel) return; // rita inte om medan någon skriver
  box.dataset.nyckel = nyckel;
  const svar = _json(el.krockar_json.value);
  box.innerHTML = "";
  lista.forEach(k => {
    const rad = document.createElement("label");
    rad.style.cssText = "display:block;margin:0.6rem 0;text-transform:none;letter-spacing:0;font-size:13px;";
    rad.innerHTML = `<span>${escapeHtml(k.text)}</span><input type="text" placeholder="Varför?" style="margin-top:0.3rem;">`;
    const inp = rad.querySelector("input");
    inp.dataset.krock = k.id;
    inp.value = svar[k.id] || "";
    inp.oninput = () => {
      const nu = _json(el.krockar_json.value);
      nu[k.id] = inp.value;
      el.krockar_json.value = JSON.stringify(nu);
      resetGeneratedPdf();
    };
    box.appendChild(rad);
    k.falt.forEach(([namn, text]) => {
      const knapp = document.createElement("button");
      knapp.type = "button"; knapp.className = "btn-ghost"; knapp.textContent = `Gå till ${text}`;
      knapp.style.cssText = "margin:0 0.5rem 0.6rem 0;";
      knapp.onclick = () => {
        const fg = document.querySelector(`#certForm [name="${namn}"]`).closest(".field-group");
        fg.classList.add("missing");
        fg.scrollIntoView({ behavior: "smooth", block: "center" });
      };
      box.appendChild(knapp);
    });
  });
}

// Samlar allt som saknas för att intyget ska vara komplett. Används både när
// intyget markeras klart och innan PDF:en till kommunen skapas.
function findMissing() {
  const form = document.getElementById("certForm");
  const el = form.elements;
  const problems = [];
  const missingGroups = [];

  form.querySelectorAll(".field-group").forEach(fg => {
    if (fg.closest(".no-print, .hidden") || fg.querySelector("#villkorAnlaggande, #kontrollList, #kontrollList2")) return;
    if (!fg.querySelector(".req")) return;
    if (!fieldGroupValue(fg)) {
      problems.push(`${fieldGroupLabel(fg)} saknas`);
      missingGroups.push(fg);
    }
  });
  if (el.anl_fabrikat.value === "annat" && !el.typ_anlaggning_annat.value.trim() && !utanNyTank(1)) {
    problems.push("ange fabrikat och modell (Annat)");
    missingGroups.push(el.typ_anlaggning_annat.closest(".field-group"));
  }
  const slots = anl2Aktiv() ? [1, 2] : [1];
  slots.forEach(n => {
    const S = ANL_SLOT[n];
    const namn = slots.length > 1 ? ` (delanläggning ${n})` : "";
    if (el[S.fab].value === "annat" && !el[S.annat].value.trim() && !utanNyTank(n)) {
      problems.push("ange fabrikat och modell (Annat)" + namn);
      missingGroups.push(el[S.annat].closest(".field-group"));
    }
    const kontroll = currentKontrollpunkter(n);
    if (!kontroll.length) {
      problems.push("välj fabrikat och modell så att kontrollpunkterna visas" + namn);
      missingGroups.push(document.getElementById(S.list).closest(".field-group"));
    } else {
      const state = getKontrollState(n);
      const fb = forankringsBedomning(n);
      const ej = kontroll.filter(k => !(state[k.id] === "ok" || (k.cond && state[k.id] === "na" && !(/forankring/.test(k.id) && fb && fb.krav))));
      if (ej.length) {
        problems.push(`${ej.length} kontrollpunkt${ej.length > 1 ? "er" : ""} enligt installationsanvisningen är inte avbockade` + namn);
        missingGroups.push(document.getElementById(S.list).closest(".field-group"));
      }
    }
  });
  // Toalettlösning och avloppsvatten måste gå ihop
  const vatten = slots.map(n => el[ANL_SLOT[n].vatten].value).join(" ");
  if (el.toalett.value && !el.toalett.value.startsWith("Vattentoalett") && /WC/.test(vatten)) {
    problems.push(`toalettlösningen är ${el.toalett.value.toLowerCase()}, men en delanläggning tar emot WC-vatten`);
    missingGroups.push(el.toalett.closest(".field-group"));
  }
  if (el.toalett.value.startsWith("Vattentoalett") && vatten && !/WC/.test(vatten)) {
    problems.push("toalettlösningen är vattentoalett, men ingen delanläggning tar emot WC-vatten");
    missingGroups.push(el.toalett.closest(".field-group"));
  }
  if (!currentSignatureData()) {
    problems.push("underskrift saknas");
    missingGroups.push(document.getElementById("sigPad").closest(".field-group"));
  }
  if (currentPhotos.length + currentPendingPhotos.length === 0) {
    problems.push("inga foton (kommunen kräver fotodokumentation)");
    missingGroups.push(document.getElementById("photoCategories"));
  }
  if (!el.beslut_path.value) {
    problems.push(el.beslut_filnamn.value
      ? "tillståndsbeslutet är inläst men inte sparat – ladda upp det igen när du har nät"
      : "tillståndsbeslutet är inte uppladdat");
    missingGroups.push(document.getElementById("beslutFile").closest(".field-group"));
  }
  if (el.utf_avviker.checked && !arForklaring(el.utf_avvikelser.value)) {
    problems.push("beskriv hur anläggningen avviker");
    missingGroups.push(el.utf_avviker.closest(".field-group"));
  }
  const sprid = el.spridningssystem.value;
  [["platta_hojd", "Spridarplattans höjd", sprid === "Moduler på spridarplattor"], ["modul_hojd", "Modulens höjd", sprid.startsWith("Moduler")]].forEach(([n, namn, krav]) => {
    if (krav && !faltDolt(n) && _num(el[n].value) === null) {
      problems.push(`${namn} saknas`);
      missingGroups.push(el[n].closest(".field-group"));
    }
  });
  const anl = getVillkor().filter(v => v.grupp === "anlaggande");
  if (anl.length) {
    const notOk = anl.filter(v => !v.ok && !isInlamningsVillkor(v) && !isInfoVillkor(v)).map(v => v.nr);
    if (notOk.length) problems.push(`villkor ${notOk.join(", ")} är inte avbockade`);
  } else if (!el.villkor_last_manuellt.checked) {
    problems.push("villkoren för anläggandet är inte bekräftade");
  }
  if (problems.some(p => p.startsWith("villkor"))) {
    missingGroups.push(document.getElementById("villkorAnlaggande").closest(".field-group"));
  }
  krockarVisade = true;
  renderKrockar();
  const forklaring = _json(el.krockar_json.value);
  const oforklarade = findKrockar().filter(k => !arForklaring(forklaring[k.id]));
  if (oforklarade.length) {
    oforklarade.forEach(k => problems.push(`rätta eller förklara: ${k.text}`));
    missingGroups.push(document.getElementById("krockWrap"));
  }
  return { problems, missingGroups };
}

function showMissing(problems, missingGroups, action) {
  document.querySelectorAll(".missing").forEach(e => e.classList.remove("missing"));
  if (!problems.length) return true;
  missingGroups.forEach(g => g && g.classList.add("missing"));
  const shown = problems.slice(0, 12);
  const more = problems.length - shown.length;
  alert(`${action} går inte än. Det här saknas:\n\n• ` + shown.join("\n• ") +
    (more > 0 ? `\n• …och ${more} till` : "") +
    "\n\nFälten är markerade med rött. Du kan spara som utkast under tiden.");
  const first = missingGroups.find(Boolean);
  if (first) first.scrollIntoView({ behavior: "smooth", block: "center" });
  return false;
}

function validateBeforeDone() {
  const { problems, missingGroups } = findMissing();
  return showMissing(problems, missingGroups, "Att markera intyget klart");
}

function currentSignatureData() {
  if (sigDirty) return sigCanvas.toDataURL("image/png");
  if (sigCleared) return null;
  return (currentCertificate && currentCertificate.signature_data) || null;
}

// ---------- Spara beslutsfilen ----------

async function uploadBeslutFile(file) {
  const el = document.getElementById("certForm").elements;
  const orgId = currentCertificate.org_id;
  const path = `${orgId}/beslut/${currentCertificate.client_id}_${Date.now()}.pdf`;
  const { error } = await sb.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: "application/pdf" });
  if (error) throw error;
  const old = el.beslut_path.value;
  el.beslut_path.value = path;
  if (old && old !== path) sb.storage.from(PHOTO_BUCKET).remove([old]).catch(() => {});
  document.getElementById("beslutView").classList.remove("hidden");
}

async function openSavedBeslut(e) {
  e.preventDefault();
  const path = document.getElementById("certForm").elements.beslut_path.value;
  if (!path) return;
  const { data, error } = await sb.storage.from(PHOTO_BUCKET).createSignedUrl(path, 600);
  if (error) { alert("Kunde inte öppna beslutet: " + error.message); return; }
  window.open(data.signedUrl, "_blank");
}

function printWithFileName() {
  updateKommunMail();
  const ref = refString();
  const old = document.title;
  // Webbläsaren använder sidans titel som förslag på filnamn när man sparar som PDF
  if (ref) document.title = ("Utförandeintyg " + ref).replace(/[–:\/\\]/g, " ").replace(/\s+/g, " ").trim();
  const restore = () => { document.title = old; window.removeEventListener("afterprint", restore); };
  window.addEventListener("afterprint", restore);
  window.print();
}

// ==================================================================
// GPS
// ==================================================================

// Hämtas bara när entreprenören trycker på knappen. Intyget förbereds ofta hemma, och då
// skulle en automatisk position peka på fel plats.
function captureGPS() {
  const statusEl = document.getElementById("gpsStatus");
  if (!navigator.geolocation) {
    alert("Denna enhet/webbläsare stödjer inte GPS.");
    return;
  }
  statusEl.textContent = "Hämtar position…";
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const form = document.getElementById("certForm");
      form.querySelector('[name="gps_lat"]').value = pos.coords.latitude.toFixed(6);
      form.querySelector('[name="gps_lng"]').value = pos.coords.longitude.toFixed(6);
      form.querySelector('[name="gps_accuracy_m"]').value = Math.round(pos.coords.accuracy);
      form.querySelector('[name="gps_captured_at"]').value = new Date().toISOString();
      updateGpsStatus();
    },
    (err) => {
      statusEl.textContent = "Kunde inte hämta position: " + err.message;
    },
    { enableHighAccuracy: true, timeout: 15000 }
  );
}

function updateGpsStatus() {
  const form = document.getElementById("certForm");
  const lat = form.querySelector('[name="gps_lat"]').value;
  const lng = form.querySelector('[name="gps_lng"]').value;
  const acc = form.querySelector('[name="gps_accuracy_m"]').value;
  const link = document.getElementById("gpsMapLink");
  const statusEl = document.getElementById("gpsStatus");
  if (lat && lng) {
    link.href = `https://www.google.com/maps?q=${lat},${lng}`;
    link.classList.remove("hidden");
    statusEl.textContent = `Position: ${lat}, ${lng}${acc ? " (±" + acc + " m)" : ""}`;
  } else {
    link.classList.add("hidden");
  }
}

// ==================================================================
// PHOTOS
// ==================================================================

function buildPhotoGrid() {
  const container = document.getElementById("photoCategories");
  container.innerHTML = PHOTO_CATEGORIES.map(group => `
    <div class="photo-subhead">${escapeHtml(group.group)}</div>
    <div class="photo-grid">
      ${group.items.map(item => `
        <div class="photo-card" data-key="${item.key}" id="photocard-${item.key}">
          <div class="cat-label">${escapeHtml(item.label)}</div>
          <div class="thumb-row" id="thumbs-${item.key}"></div>
          <div class="add-row">
            <label class="add-btn">
              📷 Ta bild
              <input type="file" accept="image/*" capture="environment" onchange="handlePhotoUpload('${item.key}', this)">
            </label>
            <label class="add-btn">
              🖼️ Välj fil
              <input type="file" accept="image/*" multiple onchange="handlePhotoUpload('${item.key}', this)">
            </label>
          </div>
        </div>
      `).join("")}
    </div>
  `).join("");
}

const signedUrlCache = {};

async function ensureSignedUrls(photos) {
  const missing = photos.map(p => p.storage_path).filter(path => path && !signedUrlCache[path]);
  if (!missing.length) return;
  const { data, error } = await sb.storage.from(PHOTO_BUCKET).createSignedUrls(missing, 60 * 60 * 6);
  if (error) { console.error(error); return; }
  (data || []).forEach(d => { if (d.signedUrl) signedUrlCache[d.path] = d.signedUrl; });
}

async function renderPhotoThumbnails() {
  await ensureSignedUrls(currentPhotos);
  const byCategory = {};
  currentPhotos.forEach(p => { (byCategory[p.category_key] ||= []).push({ ...p, _pending: false }); });
  currentPendingPhotos.forEach(p => {
    (byCategory[p.category_key] ||= []).push({ ...p, _pending: true, _url: URL.createObjectURL(p.blob) });
  });

  PHOTO_CATEGORIES.forEach(group => group.items.forEach(item => {
    const el = document.getElementById(`thumbs-${item.key}`);
    const card = document.getElementById(`photocard-${item.key}`);
    if (!el) return;
    const photos = byCategory[item.key] || [];
    card.classList.toggle("has-photo", photos.length > 0);
    el.innerHTML = photos.map(p => `
      <span class="thumb-wrap">
        <img class="thumb" src="${p._pending ? p._url : photoPublicUrl(p.storage_path)}" alt="">
        ${p._pending ? '<span class="thumb-pending" title="Väntar på synk">⏳</span>' : ""}
        <button type="button" class="thumb-del" onclick="${p._pending ? `deletePendingPhoto('${p.client_id}')` : `deletePhoto('${p.id}')`}">×</button>
      </span>
    `).join("");
  }));
}

function photoPublicUrl(path) {
  return signedUrlCache[path] || "";
}

async function handlePhotoUpload(categoryKey, inputEl) {
  const files = Array.from(inputEl.files || []);
  inputEl.value = "";
  for (const file of files) {
    await uploadOnePhoto(categoryKey, file);
  }
}

async function uploadOnePhoto(categoryKey, file) {
  if (arLast()) return;
  const compressedBlob = await compressImage(file, 1600, 0.75);
  const photoClientId = generateUUID();

  if (navigator.onLine) {
    if (!currentCertificate.id) {
      try { await saveDraftSilently(); } catch (e) { /* faller igenom till kö nedan */ }
    }
    if (currentCertificate.id) {
      const ok = await uploadPhotoDirect(photoClientId, categoryKey, compressedBlob);
      if (ok) return;
    }
  }

  // Offline, intyget ej synkat, eller uppladdning misslyckades: köa lokalt
  await idbPut("pending_photos", {
    client_id: photoClientId,
    certificate_client_id: currentCertificate.client_id,
    org_id: currentCertificate.org_id,
    category_key: categoryKey,
    blob: compressedBlob,
    created_at: new Date().toISOString(),
  });
  currentPendingPhotos.push({
    client_id: photoClientId,
    certificate_client_id: currentCertificate.client_id,
    category_key: categoryKey,
    blob: compressedBlob,
  });
  renderPhotoThumbnails();
  await updateSyncBadge();
}

async function uploadPhotoDirect(photoClientId, categoryKey, blob) {
  try {
    const path = `${currentCertificate.org_id}/${currentCertificate.id}/${categoryKey}_${Date.now()}.jpg`;
    const { error: uploadError } = await sb.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: "image/jpeg" });
    if (uploadError) throw uploadError;

    const { data: row, error: insertError } = await sb
      .from("certificate_photos")
      .upsert({
        client_id: photoClientId,
        certificate_id: currentCertificate.id,
        org_id: currentCertificate.org_id,
        category_key: categoryKey,
        storage_path: path,
        uploaded_by: currentProfile.id,
      }, { onConflict: "client_id" })
      .select()
      .single();
    if (insertError) throw insertError;

    currentPhotos.push(row);
    renderPhotoThumbnails();
    return true;
  } catch (e) {
    console.warn("Direktuppladdning misslyckades, köar lokalt:", e.message);
    return false;
  }
}

async function deletePhoto(photoId) {
  if (arLast()) return;
  const photo = currentPhotos.find(p => p.id === photoId);
  if (!photo) return;
  if (!confirm("Ta bort detta foto?")) return;

  await sb.storage.from(PHOTO_BUCKET).remove([photo.storage_path]);
  const { error } = await sb.from("certificate_photos").delete().eq("id", photoId);
  if (error) { alert("Kunde inte ta bort foto: " + error.message); return; }

  currentPhotos = currentPhotos.filter(p => p.id !== photoId);
  renderPhotoThumbnails();
}

async function deletePendingPhoto(clientId) {
  if (!confirm("Ta bort detta (ej synkade) foto?")) return;
  await idbDelete("pending_photos", clientId);
  currentPendingPhotos = currentPendingPhotos.filter(p => p.client_id !== clientId);
  renderPhotoThumbnails();
  await updateSyncBadge();
}

function compressImage(file, maxDim, quality) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = (e) => { img.src = e.target.result; };
    reader.onerror = reject;
    img.onload = () => {
      let { width, height } = img;
      if (width > height && width > maxDim) { height *= maxDim / width; width = maxDim; }
      else if (height > maxDim) { width *= maxDim / height; height = maxDim; }
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      canvas.toBlob(blob => resolve(blob), "image/jpeg", quality);
    };
    img.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ==================================================================
// AUTOSPARNING
// Det som fylls i sparas på enheten var tredje sekund och när sidan lämnas.
// Först vid Spara utkast skickas det till databasen, så att en annan enhets
// version aldrig skrivs över i bakgrunden.
// ==================================================================

let autosparBas = null; // formulärets innehåll när det öppnades eller senast sparades. null = av

const autosparNyckel = () => `intyg_autospar_${currentUser ? currentUser.id : ""}`;
const autosparade = () => { try { return JSON.parse(localStorage.getItem(autosparNyckel())) || []; } catch { return []; } };
const autosparTid = (a) => new Date(a.tid).toLocaleString("sv-SE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function autosparStatus(text, fel) {
  const el = document.getElementById("autosparStatus");
  el.textContent = text || "Avloppsanläggning";
  el.style.color = fel ? "#ffb4a8" : "";
}

function taBortAutospar(clientId) {
  autosparBas = null;
  try { localStorage.setItem(autosparNyckel(), JSON.stringify(autosparade().filter(a => a.client_id !== clientId))); } catch (e) { console.warn(e); }
}

const autosparInnehall = () => JSON.stringify([collectFormData(document.getElementById("certForm")), currentSignatureData()]);

function startaAutospar(auto) {
  autosparStatus("");
  if (arLast()) return;
  if (auto) { autosparBas = "återställt"; return; }
  // Vänta tills uträkningar vid öppning är klara, så att de inte räknas som ändringar
  const c = currentCertificate;
  setTimeout(() => {
    if (currentCertificate === c && autosparBas === null && !document.getElementById("view-editor").classList.contains("hidden")) autosparBas = autosparInnehall();
  }, 200);
}

function autospara() {
  if (autosparBas === null || !currentUser || !currentCertificate || arLast()) return;
  const nu = autosparInnehall();
  if (nu === autosparBas) return;
  const [form_data, signature_data] = JSON.parse(nu), c = currentCertificate, tid = new Date();
  try {
    localStorage.setItem(autosparNyckel(), JSON.stringify([
      { client_id: c.client_id, id: c.id || null, org_id: c.org_id, bas: c.updated_at || null, form_data, signature_data, tid: tid.toISOString() },
      ...autosparade().filter(a => a.client_id !== c.client_id)]));
    autosparBas = nu;
    autosparStatus(`Autosparat ${tid.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" })}`);
  } catch (e) {
    console.warn("Autosparning misslyckades", e);
    autosparStatus("Autosparas inte!", true);
  }
}

async function fortsattAutosparad(a) {
  if (a.id) {
    if (!navigator.onLine) { alert("Intyget behöver hämtas från servern. Försök igen när du har nät. Dina ändringar ligger kvar."); return; }
    const { data, error } = await sb.from("certificates").select("id, updated_at").eq("id", a.id).maybeSingle();
    if (error) { alert("Kunde inte hämta intyget: " + error.message); return; }
    if (!data) a = { ...a, id: null }; // borttaget på servern: blir ett nytt intyg
    else if (a.bas && Date.parse(data.updated_at) !== Date.parse(a.bas)
      && !confirm("Intyget har sparats på nytt efter att du gjorde ändringarna, kanske på en annan enhet.\n\nVill du ändå fortsätta med dina ändringar? När du sparar ersätter de den andra versionen.")) return;
  }
  const koad = !a.id && (await idbGetAll("pending_certificates").catch(() => [])).some(p => p.client_id === a.client_id);
  await openEditor(a.id, koad ? a.client_id : null, a);
}

function visaAutosparade() {
  const box = document.getElementById("autosparLista");
  box.innerHTML = "";
  autosparade().filter(a => !currentOrgFilter || a.org_id === currentOrgFilter).forEach(a => {
    const rad = document.createElement("div"), text = document.createElement("span"), knappar = document.createElement("div");
    rad.className = "infobox"; rad.style.marginBottom = "0.8rem"; knappar.className = "las-knappar";
    text.textContent = `Inte sparat: ${a.form_data.fastighetsbeteckning || "intyg utan fastighet"}, ${autosparTid(a)}. Finns bara på den här enheten.`;
    [["Fortsätt", () => fortsattAutosparad(a)],
      ["Släng", () => { if (confirm("Släng de osparade ändringarna? Det går inte att ångra.")) { taBortAutospar(a.client_id); visaAutosparade(); } }]].forEach(([namn, fn]) => {
      const k = document.createElement("button");
      k.type = "button"; k.className = "btn-ghost"; k.textContent = namn; k.onclick = fn; knappar.appendChild(k);
    });
    rad.append(text, knappar); box.appendChild(rad);
  });
}

// ==================================================================
// LÅSNING AV KLARA INTYG
// Själva spärren sitter i databasen (SQL/010_lasning.sql). Det här är bara
// gränssnittet, så det gör inget om någon kringgår det i webbläsaren.
// ==================================================================

let lasningFinns = true; // blir false om databasen saknar migration 010
const LASKO = "intyg_att_lasa";

const arLast = () => !!(currentCertificate && currentCertificate.locked_at);
const arLasfel = (error) => !!error && error.code === "IL001";
const lasko = () => { try { return JSON.parse(localStorage.getItem(LASKO)) || []; } catch { return []; } };
const koaLasning = (clientId) => localStorage.setItem(LASKO, JSON.stringify([...new Set([...lasko(), clientId])]));
const taBortLasning = (clientId) => localStorage.setItem(LASKO, JSON.stringify(lasko().filter(x => x !== clientId)));
const lasTid = (iso) => new Date(iso).toLocaleString("sv-SE", { timeZone: "Europe/Stockholm" });
const kontrollkod = (hash) => (hash || "").slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, "$1-");

async function lasKoade() {
  if (!lasningFinns) return;
  for (const clientId of lasko()) {
    const kvar = [
      ...(await idbGetAll("pending_certificates")).filter(p => p.client_id === clientId),
      ...(await idbGetAll("pending_photos")).filter(p => p.certificate_client_id === clientId),
    ];
    if (kvar.length) continue;
    const { data: rad, error: e1 } = await sb.from("certificates").select("id, status").eq("client_id", clientId).maybeSingle();
    if (e1) continue;
    if (!rad || rad.status !== "klar") { taBortLasning(clientId); continue; }
    const { data, error } = await sb.rpc("lock_certificate", { p_id: rad.id });
    if (error) {
      console.warn("Kunde inte låsa intyg", clientId, error.message);
      if (error.code === "IL003") { taBortLasning(clientId); alert("Intyget kunde inte låsas: " + error.message); }
      continue;
    }
    taBortLasning(clientId);
    if (currentCertificate && currentCertificate.client_id === clientId) currentCertificate = data;
  }
}

// Ett köat intyg har hunnit låsas på en annan enhet. Ändringarna blir en rättelse i stället för att försvinna.
async function gorRattelseAvKoat(cert) {
  const { data: last, error: e1 } = await sb.from("certificates").select("id").eq("client_id", cert.client_id).single();
  if (e1) throw e1;
  const { data: nyttId, error: e2 } = await sb.rpc("create_revision", { p_id: last.id });
  if (e2) throw e2;
  const { data: ny, error: e3 } = await sb.from("certificates").select("id, client_id, locked_at").eq("id", nyttId).single();
  if (e3) throw e3;
  if (ny.locked_at) throw new Error("Rättelsen är också låst"); // ligger kvar i kön, inget skrivs över
  const { client_id, org_id, created_by, ...andringar } = cert;
  const { error: e4 } = await sb.from("certificates").update({ ...andringar, status: "utkast", signature_data: null }).eq("id", nyttId);
  if (e4) throw e4;
  for (const foto of (await idbGetAll("pending_photos")).filter(p => p.certificate_client_id === client_id)) {
    await idbPut("pending_photos", { ...foto, certificate_client_id: ny.client_id });
  }
  taBortLasning(client_id);
  await idbDelete("pending_certificates", client_id);
  alert(`Intyget för ${cert.fastighetsbeteckning || "fastigheten"} var redan låst. Dina ändringar är sparade som en rättelse. Öppna den, kontrollera och skriv under på nytt.`);
}

function lasUppFormular(form) {
  form.classList.remove("last");
  form.querySelectorAll("[data-las]").forEach(el => { el.disabled = false; delete el.dataset.las; });
}

function visaLas() {
  const form = document.getElementById("certForm"), last = arLast(), c = currentCertificate;
  lasUppFormular(form);
  form.classList.toggle("last", last);
  if (last) {
    populateFormData(form, c.form_data || {});
    updateBaddar(); // omräkningar och ifyllda standardvärden vid öppning får inte synas i ett låst intyg
    form.querySelectorAll("input, select, textarea").forEach(el => { if (!el.disabled) { el.disabled = true; el.dataset.las = "1"; } });
  }
  const info = document.getElementById("lasInfo");
  info.classList.toggle("hidden", !last && !(c.version > 1));
  document.getElementById("lasText").textContent = last
    ? `🔒 Låst ${lasTid(c.locked_at)}${c.locked_by_name ? " av " + c.locked_by_name : ""}. Version ${c.version}. Kontrollkod ${kontrollkod(c.content_hash)}.`
    : `Rättelse, version ${c.version}. Det låsta intyget finns kvar. Rätta det som är fel och skriv under på nytt.`;
  document.getElementById("lasKnappar").classList.toggle("hidden", !last);
  document.getElementById("btnMarkDone").textContent = lasningFinns ? "Lås och markera klar" : "Spara och markera klar";
  document.getElementById("btnMarkDone").classList.toggle("hidden", last);
  document.getElementById("btnSaveCertificate").classList.toggle("hidden", last);
  document.getElementById("btnPrint").textContent = last ? "Skriv ut" : "Skriv ut utkast";
  document.getElementById("btnCreatePdf").textContent = last ? "📄 Hämta PDF" : "📄 Skapa PDF";
  document.getElementById("lasTips").classList.toggle("hidden", last || !lasningFinns);
  if (last && !(currentProfile.role === "owner" || currentProfile.is_global_admin)) {
    document.getElementById("btnDeleteCertificate").classList.add("hidden");
  }
}

// Fält där formuläret visar något annat än det som låstes. Ska alltid vara tom.
function lastAvvikelser() {
  const nu = collectFormData(document.getElementById("certForm")), norm = v => (v === null || v === undefined || v === false ? "" : String(v));
  return Object.entries(currentCertificate.form_data || {}).filter(([n, v]) => n in nu && norm(nu[n]) !== norm(v)).map(([n]) => n);
}

async function onSkapaRattelse() {
  if (!navigator.onLine) { alert("Att skapa en rättelse kräver internet."); return; }
  if (!confirm("Skapa en rättelse? Svar och foton kopieras till en ny version som du kan ändra. Det låsta intyget finns kvar.")) return;
  const { data, error } = await sb.rpc("create_revision", { p_id: currentCertificate.id });
  if (error) { alert("Kunde inte skapa rättelsen: " + error.message); return; }
  await openEditor(data);
}

async function onKontrolleraIntyg() {
  const { data, error } = await sb.rpc("verify_certificate", { p_id: currentCertificate.id });
  if (error) { alert("Kunde inte kontrollera intyget: " + error.message); return; }
  alert(data ? "Allt stämmer. Intyget är oförändrat sedan det låstes." : "Kontrollsumman stämmer inte. Kontakta info@avloppinorr.se.");
}

async function taBortLastIntyg() {
  if (!navigator.onLine) { alert("Att ta bort ett låst intyg kräver internet."); return; }
  if (!confirm("Intyget är låst. Vill du ta bort hela intyget med foton och underskrift? Det går inte att ångra.\n\nSpara PDF:en först om du behöver den. Att intyget har tagits bort loggas.")) return;
  const { data, error } = await sb.rpc("delete_locked_certificate", { p_id: currentCertificate.id });
  if (error) { alert("Kunde inte ta bort: " + error.message); return; }
  if (data && data.length) await sb.storage.from(PHOTO_BUCKET).remove(data);
  await goToDashboard();
}

// ==================================================================
// OFFLINE-KÖ (IndexedDB) + SYNK
// ==================================================================

const OFFLINE_DB_NAME = "installationsintyg-offline";
const OFFLINE_DB_VERSION = 1;

function openOfflineDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("pending_certificates")) {
        db.createObjectStore("pending_certificates", { keyPath: "client_id" });
      }
      if (!db.objectStoreNames.contains("pending_photos")) {
        db.createObjectStore("pending_photos", { keyPath: "client_id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function idbGetAll(storeName) {
  return openOfflineDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

function idbPut(storeName, value) {
  return openOfflineDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

function idbDelete(storeName, key) {
  return openOfflineDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}

async function syncPending() {
  if (!navigator.onLine || !currentProfile) return;
  const btn = document.getElementById("btnSyncNow");
  if (btn) btn.disabled = true;

  try {
    // 1. Synka köade intyg
    const pendingCerts = await idbGetAll("pending_certificates");
    for (const cert of pendingCerts) {
      try {
        const { data, error } = await sb
          .from("certificates")
          .upsert(cert, { onConflict: "client_id" })
          .select()
          .single();
        if (arLasfel(error)) { await gorRattelseAvKoat(cert); continue; }
        if (error) throw error;
        await idbDelete("pending_certificates", cert.client_id);
        if (currentCertificate && currentCertificate.client_id === cert.client_id) {
          currentCertificate = data;
        }
      } catch (e) {
        console.warn("Kunde inte synka intyg", cert.client_id, e.message);
      }
    }

    // 2. Synka köade foton (kräver att intyget redan har ett server-id)
    const pendingPhotos = await idbGetAll("pending_photos");
    for (const photo of pendingPhotos) {
      try {
        const { data: certRow, error: certErr } = await sb
          .from("certificates")
          .select("id, org_id")
          .eq("client_id", photo.certificate_client_id)
          .maybeSingle();
        if (certErr || !certRow) continue; // intyget inte synkat ännu, försök igen senare

        const path = `${certRow.org_id}/${certRow.id}/${photo.category_key}_${Date.now()}.jpg`;
        const { error: uploadError } = await sb.storage
          .from(PHOTO_BUCKET)
          .upload(path, photo.blob, { contentType: "image/jpeg" });
        if (uploadError) throw uploadError;

        const { error: insertError } = await sb.from("certificate_photos").upsert({
          client_id: photo.client_id,
          certificate_id: certRow.id,
          org_id: certRow.org_id,
          category_key: photo.category_key,
          storage_path: path,
          uploaded_by: currentProfile.id,
        }, { onConflict: "client_id" });
        if (insertError) throw insertError;

        await idbDelete("pending_photos", photo.client_id);
      } catch (e) {
        console.warn("Kunde inte synka foto", photo.client_id, e.message);
      }
    }

    // 3. Lås klara intyg, men först när allt som hör till dem är uppladdat
    await lasKoade();
  } finally {
    if (btn) btn.disabled = false;
    await updateSyncBadge();

    if (!document.getElementById("view-dashboard").classList.contains("hidden")) {
      await loadCertificates();
    }
    if (!document.getElementById("view-editor").classList.contains("hidden") && currentCertificate) {
      const { data: freshPhotos } = currentCertificate.id
        ? await sb.from("certificate_photos").select("*").eq("certificate_id", currentCertificate.id)
        : { data: currentPhotos };
      currentPhotos = freshPhotos || currentPhotos;
      currentPendingPhotos = (await idbGetAll("pending_photos").catch(() => []))
        .filter(p => p.certificate_client_id === currentCertificate.client_id);
      renderPhotoThumbnails();
    }
  }
}

async function updateSyncBadge() {
  const certs = await idbGetAll("pending_certificates").catch(() => []);
  const photos = await idbGetAll("pending_photos").catch(() => []);
  const count = certs.length + photos.length;

  const dot = document.getElementById("netStatusDot");
  if (dot) {
    dot.classList.toggle("online", navigator.onLine);
    dot.classList.toggle("offline", !navigator.onLine);
    dot.title = navigator.onLine ? "Online" : "Offline";
  }

  const badge = document.getElementById("syncBadge");
  if (badge) {
    if (count > 0) {
      badge.textContent = `${count} väntar på synk`;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }
}

// ==================================================================
// SIGNATURE PAD
// ==================================================================

let sigCanvas, sigCtx, sigDrawing = false;
let sigCleared = false; // användaren har tryckt "nollställ" på en sparad signatur

function wireSignaturePad() {
  sigCanvas = document.getElementById("sigCanvas");
  sigCtx = sigCanvas.getContext("2d");
  const hint = document.querySelector(".sig-hint");

  sizeSigCanvas();
  window.addEventListener("resize", sizeSigCanvas);

  function pos(e) {
    const rect = sigCanvas.getBoundingClientRect();
    if (e.touches) return { x: e.touches[0].clientX - rect.left, y: e.touches[0].clientY - rect.top };
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function start(e) {
    sigDrawing = true; sigDirty = true;
    sigCtx.beginPath();
    const p = pos(e); sigCtx.moveTo(p.x, p.y);
    hint.style.display = "none";
  }
  function move(e) {
    if (!sigDrawing) return;
    const p = pos(e);
    sigCtx.lineTo(p.x, p.y);
    sigCtx.strokeStyle = "#12264f"; sigCtx.lineWidth = 2.2; sigCtx.lineCap = "round"; sigCtx.lineJoin = "round";
    sigCtx.stroke();
  }
  function end() { sigDrawing = false; }

  sigCanvas.addEventListener("mousedown", start);
  sigCanvas.addEventListener("mousemove", move);
  sigCanvas.addEventListener("mouseup", end);
  sigCanvas.addEventListener("mouseleave", end);
  sigCanvas.addEventListener("touchstart", e => { e.preventDefault(); start(e); }, { passive: false });
  sigCanvas.addEventListener("touchmove", e => { e.preventDefault(); move(e); }, { passive: false });
  sigCanvas.addEventListener("touchend", end);

  document.querySelector(".sig-reset").onclick = clearSig;
}

// Sätter canvasens storlek efter rutan på skärmen utan att radera det som redan är ritat.
// Körs när intyget visas (rutan har ingen storlek så länge den är dold) och när fönstret
// ändrar storlek, till exempel när tangentbordet öppnas i mobilen.
function sizeSigCanvas() {
  if (!sigCanvas) return;
  const rect = sigCanvas.parentElement.getBoundingClientRect();
  const w = Math.round(rect.width), h = Math.round(rect.height);
  if (!w || !h || (w === sigCanvas.width && h === sigCanvas.height)) return;
  let keep = null;
  if (sigCanvas.width && sigCanvas.height) {
    keep = document.createElement("canvas");
    keep.width = sigCanvas.width; keep.height = sigCanvas.height;
    keep.getContext("2d").drawImage(sigCanvas, 0, 0);
  }
  sigCanvas.width = w; sigCanvas.height = h;
  if (keep) sigCtx.drawImage(keep, 0, 0, w, h);
}

function clearSig() {
  if (sigCtx) sigCtx.clearRect(0, 0, sigCanvas.width, sigCanvas.height);
  const hint = document.querySelector(".sig-hint");
  if (hint) hint.style.display = "";
  sigDirty = false;
}

function drawSigFromDataUrl(dataUrl) {
  const img = new Image();
  // Behåll proportionerna: underskrifter från en annan skärm eller en lägre ruta ska inte dras ut
  img.onload = () => {
    const k = Math.min(sigCanvas.width / img.width, sigCanvas.height / img.height);
    sigCtx.drawImage(img, (sigCanvas.width - img.width * k) / 2, sigCanvas.height - img.height * k, img.width * k, img.height * k);
  };
  img.src = dataUrl;
  document.querySelector(".sig-hint").style.display = "none";
}

// ==================================================================
// UTIL
// ==================================================================

function generateUUID() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
