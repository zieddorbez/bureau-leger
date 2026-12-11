# Lance Bureau Léger sous Windows avec Docker Desktop : https://localhost:8443
# Dans PowerShell, depuis le dossier du projet :
#   powershell -ExecutionPolicy Bypass -File deploiement\local.ps1          démarre (crée deploiement\.env au premier lancement)
#   powershell -ExecutionPolicy Bypass -File deploiement\local.ps1 demo     ajoute le cabinet de démonstration (agent@demo.tn / Demo-Bureau-2026)
#   powershell -ExecutionPolicy Bypass -File deploiement\local.ps1 arret    arrête (les données sont conservées)
# Ports : 8443 (site) et 8025 (courriels de test). À changer dans deploiement\.env si occupés.
param([string]$Action = "demarrer")
$ErrorActionPreference = "Stop"
$Ici = $PSScriptRoot
$Env = Join-Path $Ici ".env"
$Compose = @("compose", "-f", (Join-Path $Ici "docker-compose.yml"), "-f", (Join-Path $Ici "docker-compose.local.yml"), "--env-file", $Env)

function Alea {
  $o = New-Object byte[] 32
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($o)
  -join ($o | ForEach-Object { $_.ToString("x2") })
}

function Valeur([string]$Nom) {
  $ligne = Get-Content $Env | Where-Object { $_ -like "$Nom=*" } | Select-Object -First 1
  $ligne.Substring($Nom.Length + 1)
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Write-Host "Docker est introuvable. Installez et démarrez Docker Desktop, puis relancez." -ForegroundColor Red
  exit 1
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Docker Desktop ne répond pas. Démarrez-le et attendez qu'il indique « Engine running »." -ForegroundColor Red
  exit 1
}

if (-not (Test-Path $Env)) {
  $contenu = @(
    "# Essai local généré par local.ps1. Ne pas réutiliser ces secrets sur un serveur.",
    "DOMAINE=localhost",
    "PORT_HTTP=8088",
    "PORT_HTTPS=8443",
    "PORT_COURRIELS=8025",
    "ADRESSE_PUBLIQUE=https://localhost:8443",
    "COURRIEL_TLS=essai@localhost",
    "MDP_PROPRIETAIRE=$(Alea)",
    "MDP_APPLICATION=$(Alea)",
    "CLE_CHIFFREMENT_HEX=$(Alea)",
    "CLE_HMAC_HEX=$(Alea)",
    "SMTP_URL=smtp://mailpit:1025",
    "DOSSIER_SAUVEGARDES=./sauvegardes"
  ) -join "`n"
  # UTF-8 sans BOM et fins de ligne LF : un BOM casserait la première variable lue par Docker Compose.
  [System.IO.File]::WriteAllText($Env, $contenu + "`n", (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "deploiement\.env créé (secrets aléatoires)."
}

switch ($Action) {
  "demarrer" {
    docker @Compose up -d --build
    if ($LASTEXITCODE -ne 0) { Write-Host "Échec du lancement (voir les messages ci-dessus)." -ForegroundColor Red; exit 1 }
    Write-Host "Attente du démarrage…"
    $i = 0
    while (-not ((docker @Compose ps api) -match "healthy")) {
      $i++
      if ($i -gt 90) { docker @Compose logs --tail 40 api; exit 1 }
      Start-Sleep -Seconds 2
    }
    Write-Host ""
    Write-Host "Bureau Léger : https://localhost:$(Valeur 'PORT_HTTPS')   (certificat local : accepter l'avertissement du navigateur la première fois)"
    Write-Host "Courriels de test : http://localhost:$(Valeur 'PORT_COURRIELS')"
  }
  "demo"  { docker @Compose exec -e AUTORISER_DEMO=1 api node dist/prisma/seed.js }
  "arret" { docker @Compose stop }
  default { Write-Host "usage : local.ps1 [demarrer|demo|arret]"; exit 2 }
}
