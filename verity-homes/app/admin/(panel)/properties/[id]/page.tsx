import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminContent, AdminTopbar } from "@/components/admin/admin-shell";
import shellStyles from "@/components/admin/admin-shell.module.css";
import { EditorCancel, PropertyEditor } from "@/components/admin/properties/property-editor";
import { siteHost } from "@/components/admin/properties/site-host";
import { blobPathPrefix } from "@/lib/storage";
import { getAdminProperty } from "@/lib/db/queries/admin-properties";

export const metadata: Metadata = { title: "Edit property" };

/**
 * /admin/properties/[id]: the editor for one property (admin-only data, including the private
 * address, read live via getAdminProperty → requireAdmin()). Wrapped in its own <Suspense> so
 * Next 16 Cache Components / instant navigation has a boundary inside this route segment.
 */
export default function EditPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className={shellStyles.loading}>Loading property…</div>}>
      <EditPropertyContent params={params} />
    </Suspense>
  );
}

async function EditPropertyContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const property = await getAdminProperty(id);
  if (!property) notFound();
  return (
    <>
      <AdminTopbar
        title="Edit property"
        crumb={`Properties / ${property.values.title}`}
        actions={<EditorCancel />}
      />
      <AdminContent>
        <PropertyEditor
          key={property.id}
          property={{
            id: property.id,
            slug: property.slug,
            status: property.status,
            createdAt: property.createdAt.toISOString(),
            updatedAt: property.updatedAt.toISOString(),
            images: property.images,
            videos: property.videos,
          }}
          initialValues={property.values}
          siteHost={siteHost()}
          uploadPrefix={blobPathPrefix()}
        />
      </AdminContent>
    </>
  );
}
