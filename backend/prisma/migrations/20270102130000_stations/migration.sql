-- « Qui sert ? » : browsers that several people share, and a PIN for each person (auth/stations.ts). Additive. Going back to the
-- version before: the PINs and the stations stay unused, and everyone signs in with their password, as before.
ALTER TABLE "SEVUser" ADD COLUMN "pinHash" TEXT,
ADD COLUMN "pinDigits" INTEGER,
ADD COLUMN "pinFailures" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "Station" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "secretHash" TEXT NOT NULL,
    "lockMinutes" INTEGER NOT NULL DEFAULT 5,
    "addedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "Station_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Station_secretHash_key" ON "Station"("secretHash");

CREATE INDEX "Station_operatorId_idx" ON "Station"("operatorId");

ALTER TABLE "Station" ADD CONSTRAINT "Station_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
