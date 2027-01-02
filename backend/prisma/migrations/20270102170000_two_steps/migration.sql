-- Two-step sign-in (auth/two-steps.ts). Additive: nobody has it until they turn it on.
ALTER TABLE "SEVUser" ADD COLUMN "twoStepSecretEnc" TEXT,
ADD COLUMN "twoStepSince" TIMESTAMP(3),
ADD COLUMN "twoStepLast" INTEGER,
ADD COLUMN "twoStepFailures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "twoStepFailedAt" TIMESTAMP(3),
ADD COLUMN "recoveryCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
