// Test de l'ouverture de session avec un jeton du hub (en plus de l'ancienne connexion).
// node tests/hub.test.cjs
const { creerContexte, signer, verifierJeton } = require('./gas-mock.cjs');
const APP = 'verbes';
const A = {
  algebre: { nip: '9081726354', corps: (id) => ({ tentatives: [{ id, date: new Date().toISOString(), module: 'm2', theme: 'addsous', niveau: 1, question: 'Réduis', reponse: '-3x+2', attendu: '-3x+2', resultat: 1, essais: 1, temps: 12, serie: 's', mode: 'module' }] }) },
  plume: { nip: '9081726354', corps: (id) => ({ tentatives: [{ id, date: new Date().toISOString(), module: 'm3', theme: 'a', niveau: 6, question: 'Il ___ faim', reponse: 'a', attendu: 'a', resultat: 1, essais: 1, temps: 12, serie: 's', mode: 'entrainement' }] }) },
  verbes: { nip: '9081726354', corps: (id) => ({ data: { id, bloc: 1, mode: 'entrainement', score: 5, max: 10, pct: 50, duree: 30, questions: 10, reussis: 'go', rates: 'be' } }) },
}[APP];
const { ctx, call, sheets, props } = creerContexte(__dirname + '/../apps-script/Code.gs');
let fail = 0;
const ok = (name, cond, info) => { if (!cond) { fail++; console.log('ÉCHEC', name, info ? JSON.stringify(info) : ''); } };
const SECRET = 'ab'.repeat(32);
const maintenant = Date.now();
const eleve = (code, extra = {}) => signer({ aud: APP, r: 'e', code, groupe: code.split('-').slice(0, 2).join('-'), ens: 'mroy', iat: maintenant, exp: maintenant + 12 * 3600000, ...extra }, SECRET);
const prof = (groupes, extra = {}) => signer({ aud: APP, r: 't', id: 'mroy', nom: 'Mme Roy', groupes, iat: maintenant, exp: maintenant + 6 * 3600000, ...extra }, SECRET);
const adm = (extra = {}) => signer({ aud: APP, r: 'a', id: 'admin', nom: 'Administrateur', groupes: ['ESL-201', 'PDR-301'], iat: maintenant, exp: maintenant + 6 * 3600000, ...extra }, SECRET);
ctx.preparerFeuille();

// ---- sans secret
let r = call('studentSession', { code: 'ESL-201-DL', token: eleve('ESL-201-DL') });
ok('sans secret : refusé, avec explication', !r.ok && /secret/i.test(r.error), r);
ok('ping : le secret manque', call('ping').hub.secret === false && call('ping').hub.appId === APP);
props.HUB_SECRET = SECRET;
ok('ping : le secret est là (sans le montrer)', call('ping').hub.secret === true && !JSON.stringify(call('ping')).includes(SECRET));

// ---- élève
const T1 = eleve('ESL-201-DL');
r = call('studentSession', { code: 'ESL-201-DL', token: T1 });
ok('ouverture de session élève', r.ok && r.progression === null, r);
ok('ligne créée dans Élèves (progression seulement)', sheets['Élèves'].rows.some((x) => x[0] === 'ESL-201-DL' && !x[1]));
ok('sauver la progression', call('saveProgress', { code: 'ESL-201-DL', token: T1, progression: { v: 1, xp: 3, n: 3 } }).ok);
r = call('studentSession', { code: 'ESL-201-DL', token: T1 }); ok('progression retrouvée', r.progression && r.progression.n === 3, r);
ok('submit avec le jeton du hub', call('submit', { code: 'ESL-201-DL', token: T1, ...A.corps('r1') }).ok);
ok('submit pour un 2e groupe', call('submit', { code: 'PDR-301-AB', token: eleve('PDR-301-AB'), ...A.corps('r2') }).ok);
ok('doublon ignoré', (call('submit', { code: 'ESL-201-DL', token: T1, ...A.corps('r1') }), true));

// ---- jetons refusés
const mauvais = {
  'code différent': { code: 'ESL-201-XX', token: T1 },
  'autre application': { code: 'ESL-201-DL', token: eleve('ESL-201-DL', { aud: 'autre' }) },
  'signature falsifiée': { code: 'ESL-201-DL', token: T1.slice(0, -3) + 'AAA' },
  'mauvais secret': { code: 'ESL-201-DL', token: signer({ aud: APP, r: 'e', code: 'ESL-201-DL', exp: maintenant + 1e7 }, 'cd'.repeat(32)) },
  'jeton enseignant utilisé comme élève': { code: 'ESL-201-DL', token: prof(['ESL-201']) },
  'ordure': { code: 'ESL-201-DL', token: 'abc.def' },
  'expiré': { code: 'ESL-201-DL', token: eleve('ESL-201-DL', { exp: maintenant - 1000 }) },
};
Object.entries(mauvais).forEach(([nom, d]) => { const x = call('studentSession', d); ok('refusé : ' + nom, !x.ok && /expir|reli|hub/i.test(x.error), x); });
ok('message de reconnexion reconnu par le client', /expir/i.test(call('studentSession', mauvais['expiré']).error));
ok('envoi différé : jeton expiré depuis 2 jours accepté', call('submit', { code: 'ESL-201-DL', token: eleve('ESL-201-DL', { exp: maintenant - 2 * 86400000 }), ...A.corps('r3') }).ok);
ok('envoi différé : expiré depuis 40 jours refusé', !call('submit', { code: 'ESL-201-DL', token: eleve('ESL-201-DL', { exp: maintenant - 40 * 86400000 }), ...A.corps('r4') }).ok);
ok('pas de session avec un jeton expiré depuis 2 jours', !call('studentSession', { code: 'ESL-201-DL', token: eleve('ESL-201-DL', { exp: maintenant - 2 * 86400000 }) }).ok);

// ---- enseignant et administrateur
const lignes = (x) => (x.lignes || []).map((l) => String(l.code).split('-').slice(0, 2).join('-'));
r = call('getResults', { token: prof(['ESL-201']) }); ok('l\'enseignant ne voit que son groupe', r.ok && r.lignes.length >= 1 && lignes(r).every((g) => g === 'ESL-201'), r);
r = call('getResults', { token: adm() }); ok('l\'admin voit tout', r.ok && new Set(lignes(r)).size === 2, lignes(r));
r = call('getResults', { token: prof([]) }); ok('aucun groupe : aucun résultat', r.ok && r.lignes.length === 0, r);
ok('whoami', call('whoami', { token: prof(['ESL-201']) }).session.hub === true);
r = call('listGroups', { token: prof(['ESL-201']) }); ok('mes groupes (du jeton)', r.ok && r.groupes.length === 1 && r.groupes[0].groupe === 'ESL-201' && r.groupes[0].enseignant === 'mroy', r);
r = call('listGroups', { token: adm() }); ok('groupes de l\'admin', r.groupes.length === 2 && r.orphelins.length === 0, r);
ok('jeton enseignant expiré', !call('getResults', { token: prof(['ESL-201'], { exp: maintenant - 1000 }) }).ok);
ok('jeton élève utilisé comme enseignant', !call('getResults', { token: T1 }).ok);
ok('mauvais secret enseignant', !call('getResults', { token: signer({ aud: APP, r: 'a', id: 'admin', groupes: [], exp: maintenant + 1e7 }, 'cd'.repeat(32)) }).ok);
for (const [action, body] of [['createGroup', { ecole: 'ESL', numero: '202' }], ['saveSchool', { nouveau: true, id: 'XX', nom: 'x' }], ['changePin', { nouveau: '12345678' }],
  ['resetStudentPin', { code: 'ESL-201-DL' }], ['saveTeacher', { nouveau: true, identifiant: 'zz', nom: 'Z', pin: '123456' }], ['reassignGroup', { groupe: 'ESL-201', proprietaire: 'admin' }]]) {
  for (const t of [prof(['ESL-201']), adm()]) { const x = call(action, { token: t, ...body }); ok(`${action} refusé dans le hub (${t === undefined ? '' : 'jeton'})`, !x.ok && /hub/.test(x.error), x); }
}
ok('suppression complète du groupe refusée', !call('deleteGroup', { token: prof(['ESL-201']), groupe: 'ESL-201' }).ok);
ok('effacer les résultats d\'un autre groupe refusé', !call('deleteGroup', { token: prof(['ESL-201']), groupe: 'PDR-301', resultatsSeulement: true }).ok);
const avant = call('getResults', { token: adm() }).lignes.length;
r = call('deleteGroup', { token: prof(['ESL-201']), groupe: 'ESL-201', resultatsSeulement: true });
ok('effacer les résultats de son groupe', r.ok && call('getResults', { token: adm() }).lignes.length < avant && lignes(call('getResults', { token: adm() })).every((g) => g === 'PDR-301'), r);

// ---- Plume : niveau du groupe et enseignant propriétaire (viennent du jeton)
if (APP === 'plume') {
  ok('niveau d\'un groupe du hub', call('setGroupLevel', { token: prof(['ESL-201']), groupe: 'ESL-201', niveau: 7 }).ok);
  ok('niveau d\'un groupe étranger refusé', !call('setGroupLevel', { token: prof(['ESL-201']), groupe: 'PDR-301', niveau: 7 }).ok);
  r = call('studentSession', { code: 'ESL-201-DL', token: T1 }); ok('contenu : niveau du groupe', r.ok && r.contenu && r.contenu.niveau === 7, r);
  ok('niveau relu dans mes groupes', call('listGroups', { token: prof(['ESL-201']) }).groupes[0].niveau === 7);
  ok('contenu : enseignant propriétaire du jeton', (call('saveItem', { token: prof(['ESL-201']), item: { type: 'texte', theme: 'a', niv: 6, enonce: 'Il ___ faim', reponses: ['a'], portee: 'moi' } }), call('studentSession', { code: 'ESL-201-DL', token: T1 }).contenu.items.length >= 1));
}

// ---- l'ancienne connexion fonctionne toujours (phase de transition)
ctx.enregistrerNipAdmin_(A.nip);
r = call('login', { identifiant: 'admin', pin: A.nip }); ok('ancienne connexion admin', r.ok, r); const tA = r.token;
ok('école (ancienne connexion)', call('saveSchool', { token: tA, nouveau: true, id: 'ESL', nom: 'École du Lac' }).ok);
ok('enseignant (ancienne connexion)', call('saveTeacher', { token: tA, nouveau: true, identifiant: 'mroy', nom: 'Mme Roy', pin: '43215678' }).ok);
r = call('login', { identifiant: 'mroy', pin: '43215678' }); const tR = r.token;
ok('groupe (ancienne connexion)', call('createGroup', { token: tR, ecole: 'ESL', numero: '201', niveau: 6 }).ok);
r = call('studentRegister', { code: 'ESL-201-ZZ', pin: '4825' }); ok('élève (ancienne connexion)', r.ok && r.token, r); const tokOld = r.token;
ok('submit (ancienne connexion)', call('submit', { code: 'ESL-201-ZZ', token: tokOld, ...A.corps('old1') }).ok);
r = call('listGroups', { token: tR }); ok('l\'enseignant (ancienne connexion) voit ses groupes locaux', r.groupes.some((g) => g.groupe === 'ESL-201'), r);

// ---- exportation vers le hub puis importation et utilisation du jeton du hub par l'application
const hub = creerContexte(__dirname + '/../../hub-eleves/apps-script/Code.gs');
ctx.exporterPourHub();
const exp = sheets['Export-hub-' + APP];
ok('onglet d\'export créé', exp && exp.rows[0][0] === 'EXPORT-HUB' && exp.rows[0][2] === APP, exp && exp.rows[0]);
ok('export : types de lignes', ['ECOLE', 'GROUPE', 'ENSEIGNANT', 'ELEVE'].every((t) => exp.rows.some((x) => x[0] === t)), exp.rows.map((x) => x[0]));
ok('export : aucun NIP en clair', !JSON.stringify(exp.rows).includes('4825') && !JSON.stringify(exp.rows).includes('43215678'));
ok('export : les élèves sans NIP (créés par le hub) ne sont pas exportés', !exp.rows.some((x) => x[0] === 'ELEVE' && x[1] === 'ESL-201-DL'));
hub.ctx.preparerFeuille();
hub.ctx.enregistrerNipAdmin_('2468013579');
hub.props.HUB_SECRET = SECRET;
const hA = hub.call('login', { identifiant: 'admin', pin: '2468013579' }).token;
hub.call('saveApp', { token: hA, id: APP, matiere: hub.sheets['Applications'].rows.find((x) => x[0] === APP)[1], url: 'https://dcyr.github.io/' + APP + '/', actif: true });
const bilan = hub.ctx.importerValeurs_(exp.rows, 'Export-hub-' + APP, []);
ok('import dans le hub', bilan.ecoles === 1 && bilan.enseignants === 1 && bilan.groupes === 1 && bilan.eleves === 1, bilan);
r = hub.call('studentLogin', { code: 'ESL-201-ZZ', pin: '4825' }); ok('l\'élève garde son NIP dans le hub', r.ok && r.apps.some((a) => a.id === APP), r);
const lanc = hub.call('studentLaunch', { code: 'ESL-201-ZZ', token: r.token, app: APP });
ok('le hub lance l\'application', lanc.ok && lanc.url === 'https://dcyr.github.io/' + APP + '/', lanc);
r = call('studentSession', { code: 'ESL-201-ZZ', token: lanc.token }); ok('l\'application accepte le jeton fabriqué par le vrai hub', r.ok, r);
ok('submit avec ce jeton', call('submit', { code: 'ESL-201-ZZ', token: lanc.token, ...A.corps('hub1') }).ok);
const hr = hub.call('login', { identifiant: 'mroy', pin: '43215678' }); ok('l\'enseignant garde son NIP dans le hub', hr.ok && hr.session.matieres.length === 1, hr);
const lt = hub.call('launchTeacher', { token: hr.token, app: APP });
ok('jeton enseignant du hub', lt.ok && verifierJeton(lt.token, SECRET).groupes.join() === 'ESL-201', lt);
r = call('getResults', { token: lt.token }); ok('l\'application accepte le jeton enseignant du vrai hub', r.ok && r.lignes.some((l) => l.code === 'ESL-201-ZZ'), r);
r = call('listGroups', { token: hub.call('launchTeacher', { token: hub.call('login', { identifiant: 'admin', pin: '2468013579' }).token, app: APP }).token });
ok('jeton administrateur du hub', r.ok && r.groupes.some((g) => g.groupe === 'ESL-201'), r);

console.log(fail ? `${fail} échec(s)` : `${APP} + hub : tous les tests passent ✔`);
process.exit(fail ? 1 : 0);
