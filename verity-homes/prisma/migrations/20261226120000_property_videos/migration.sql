
-- CreateEnum
CREATE TYPE "VideoKind" AS ENUM ('UPLOAD', 'YOUTUBE', 'INSTAGRAM', 'TIKTOK');

-- CreateTable
CREATE TABLE "PropertyVideo" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "kind" "VideoKind" NOT NULL DEFAULT 'UPLOAD',
    "url" TEXT NOT NULL,
    "pathname" TEXT,
    "externalId" TEXT,
    "title" TEXT NOT NULL DEFAULT '',
    "posterUrl" TEXT,
    "contentType" TEXT,
    "sizeBytes" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PropertyVideo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PropertyVideo_propertyId_sortOrder_idx" ON "PropertyVideo"("propertyId", "sortOrder");

-- AddForeignKey
ALTER TABLE "PropertyVideo" ADD CONSTRAINT "PropertyVideo_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

