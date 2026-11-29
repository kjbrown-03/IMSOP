-- Enrôlement des praticiens par la coordination : ce que relevait le
-- formulaire de cartographie, tenu jusqu'ici hors de la plateforme.
-- Colonnes facultatives : aucune fiche existante n'est touchée.
ALTER TABLE "MedecinLocal" ADD COLUMN "sexe" TEXT;
ALTER TABLE "MedecinLocal" ADD COLUMN "anneeNaissance" INTEGER;
ALTER TABLE "MedecinLocal" ADD COLUMN "lieuNaissance" TEXT;
ALTER TABLE "MedecinLocal" ADD COLUMN "districtSante" TEXT;
ALTER TABLE "MedecinLocal" ADD COLUMN "aireSante" TEXT;
ALTER TABLE "MedecinLocal" ADD COLUMN "pathologies" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "MedecinLocal" ADD COLUMN "enroleParId" TEXT;
ALTER TABLE "MedecinLocal" ADD COLUMN "enroleLe" TIMESTAMP(3);

-- Fiches d'enrôlement déposées sur la page publique, adressées au comité
-- scientifique. Aucune table existante n'est modifiée.
CREATE TYPE "StatutEnrolement" AS ENUM ('EN_ATTENTE', 'COMPTE_CREE', 'REFUSEE');

CREATE TABLE "Enrolement" (
    "id" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "statut" "StatutEnrolement" NOT NULL DEFAULT 'EN_ATTENTE',
    "fullName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "donnees" JSONB NOT NULL,
    "motifRefus" TEXT,
    "compteUserId" TEXT,
    "traiteParId" TEXT,
    "traiteLe" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Enrolement_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Enrolement_statut_createdAt_idx" ON "Enrolement"("statut", "createdAt");
CREATE INDEX "Enrolement_phone_idx" ON "Enrolement"("phone");
