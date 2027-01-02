-- What the kitchen has of a bill (transactions/kitchen-state.ts). Additive: null until a first slip is printed for it.
ALTER TABLE "Transaction" ADD COLUMN "kitchen" JSONB;
