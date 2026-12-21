import { db } from '@/lib/db'
import { FILAMENT_CATALOG_SEED } from '@/lib/filament-catalog-seed'
import { notFound } from 'next/navigation'

export const dynamic = 'force-dynamic'

export default async function PublicShareBundlePage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const bundle = await db.shareBundle.findUnique({ where: { token } })
  if (!bundle || !bundle.isActive) notFound()

  await db.shareBundle.update({
    where: { id: bundle.id },
    data: { viewCount: { increment: 1 } },
  }).catch(() => undefined)

  const skus: string[] = (() => {
    try { return JSON.parse(bundle.skusJson || '[]') } catch { return [] }
  })()

  const items = FILAMENT_CATALOG_SEED.filter((i) => skus.includes(i.sku))

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="rounded-2xl bg-gradient-to-r from-slate-900 to-[#0f4c81] text-white p-6 shadow-md">
          <div className="text-xs uppercase tracking-widest text-sky-300">NexFab 3D · Product & TDS Package</div>
          <h1 className="text-2xl font-bold mt-1">{bundle.title}</h1>
          {bundle.description && <p className="text-sm text-slate-200 mt-2">{bundle.description}</p>}
        </div>

        <div className="space-y-4">
          {items.map((item) => (
            <div key={item.sku} className="rounded-xl border bg-white p-5 shadow-sm space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-sky-100 text-sky-800 mr-2">
                    {item.sku}
                  </span>
                  <span className="font-semibold text-base">{item.nameEn}</span>
                </div>
                <span className="text-xs text-slate-500">HS: {item.hsCode} · {item.certifications}</span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs text-slate-600 bg-slate-50 p-3 rounded-lg">
                <div><strong>Spec:</strong> {item.sizeSpec}</div>
                <div><strong>MOQ:</strong> {item.moq} {item.unit}s</div>
                <div><strong>Packing:</strong> {item.unitsPerCarton}/CTN ({item.packLength}×{item.packWidth}×{item.packHeight}cm)</div>
                <div><strong>Weight:</strong> {item.packWeight}kg gross</div>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 leading-relaxed pt-1">
                {item.descriptionZh}
              </pre>
            </div>
          ))}
        </div>

        {bundle.notes && (
          <div className="rounded-xl border bg-white p-4 text-xs text-slate-600">
            <strong>Notes:</strong> {bundle.notes}
          </div>
        )}
        <div className="text-center text-xs text-slate-400">
          Powered by NexFab 3D Export Supply Chain · Contact us for FOB/CIF quotation & free sample spools.
        </div>
      </div>
    </div>
  )
}
