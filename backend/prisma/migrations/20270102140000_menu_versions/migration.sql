-- What the menu said, and when. Additive only: a column that may be empty and a new table, which the previous release does not
-- read (rollback). The menu as it stands gets its first versions with the first change, or the first look (menu/menu-history.ts).

-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "contents" TEXT;

-- CreateTable
CREATE TABLE "MenuItemVersion" (
    "id" TEXT NOT NULL,
    "operatorId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contents" TEXT,
    "category" TEXT,
    "unitPriceCents" INTEGER NOT NULL,
    "tax" "ItemTax" NOT NULL,
    "from" TIMESTAMP(3) NOT NULL,
    "until" TIMESTAMP(3),

    CONSTRAINT "MenuItemVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MenuItemVersion_operatorId_until_idx" ON "MenuItemVersion"("operatorId", "until");

-- CreateIndex
CREATE INDEX "MenuItemVersion_itemId_until_idx" ON "MenuItemVersion"("itemId", "until");

-- AddForeignKey
ALTER TABLE "MenuItemVersion" ADD CONSTRAINT "MenuItemVersion_operatorId_fkey" FOREIGN KEY ("operatorId") REFERENCES "Operator"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
