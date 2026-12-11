const fr = {
  langName: "Français",
  switchTo: "العربية",
  switchLabel: "Afficher en arabe",
  appName: "Nabd",
  pcOf: "Poste du service",
  listSep: ", ",

  status: {
    checking: "Recherche du serveur de ce poste…",
    connected: "Connecté au réseau de l'hôpital",
    connectedSome: "Connecté. Certains services ne répondent pas",
    offline: "Hors réseau. La connexion fonctionne quand même",
    offlineHelp: "Vous travaillez sur les données de ce poste. Elles seront partagées au retour du réseau.",
    rebuilding: "Reconstruction des données en cours",
    rebuildingHelp: "La connexion reprendra quand les données des autres services seront copiées.",
    waitingFor: "En attente de : {list}",
    unreachable: "Le serveur de ce poste ne répond pas",
    unreachableHelp: "Vérifiez que Nabd est lancé sur ce PC, puis réessayez.",
    reachable: "Services joignables",
    reachableNone: "Aucun autre service joignable",
    peerOk: "joignable",
    peerDown: "injoignable",
  },

  form: {
    title: "Connexion",
    intro: "Entrez votre identifiant et votre mot de passe.",
    username: "Identifiant",
    usernameHint: "Par exemple H-A-er_nurse",
    password: "Mot de passe",
    show: "Afficher le mot de passe",
    hide: "Masquer le mot de passe",
    submit: "Se connecter",
    submitting: "Connexion…",
    blockedRebuild: "Connexion suspendue",
  },

  errors: {
    missing: "Entrez votre identifiant et votre mot de passe.",
    wrongPassword: "Identifiant ou mot de passe incorrect. Vérifiez les majuscules et réessayez.",
    locked: "Trop d'essais. Compte bloqué sur ce poste encore {s} s.",
    lockedOver: "Vous pouvez réessayer maintenant.",
    unreachable: "Le serveur de ce poste ne répond pas. Vérifiez que Nabd est lancé, puis réessayez.",
    wrongDept: "Votre rôle travaille au service {dept}, pas ici. Ouvrez le poste du service {dept}.",
    rebuilding: "Ce poste reconstruit ses données. Attendez la fin, ou utilisez le poste d'un autre service.",
    other: "Connexion refusée : {detail}",
  },

  demo: {
    title: "Comptes de démonstration",
    note: "Visible en développement seulement. Mot de passe\u00a0:\u00a0nabd\u2011demo",
    here: "ce poste",
    fill: "Remplir avec {name}",
  },

  home: {
    hello: "Bonjour {name}",
    signedInAs: "Connecté en tant que",
    role: "Rôle",
    department: "Service",
    id: "Identifiant",
    placeholder: "Les écrans du service arrivent ici.",
    logout: "Se déconnecter",
    loading: "Chargement de votre session…",
  },

  roles: {
    admission_officer: "Agent d'admission",
    er_nurse: "Infirmier des urgences",
    er_physician: "Médecin urgentiste",
    ward_nurse: "Infirmier de service",
    ward_physician: "Médecin de service",
    lab_technician: "Technicien de laboratoire",
    lab_biologist: "Biologiste",
    pharmacist: "Pharmacien",
    surgeon: "Chirurgien",
    or_coordinator: "Coordinateur du bloc",
    radiographer: "Manipulateur radio",
    radiologist: "Radiologue",
    midwife: "Sage-femme",
    obstetrician: "Gynécologue-obstétricien",
    privacy_officer: "Délégué à la protection des données",
    hospital_manager: "Direction de l'hôpital",
  } as Record<string, string>,
};

export default fr;
export type Dict = typeof fr;
