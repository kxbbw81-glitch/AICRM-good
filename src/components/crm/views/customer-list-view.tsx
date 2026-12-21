'use client'

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Search, Download, LayoutGrid, List, UserPlus, Undo2 } from 'lucide-react'
import { format } from 'date-fns'
import { zhCN } from 'date-fns/locale'
import { toast } from 'sonner'
import { useCRMStore } from '@/store/use-crm-store'
import { DataTable } from '@/components/crm/data-table'
import { StatusBadge } from '@/components/crm/status-badge'
import { INQUIRY_SOURCE_LABELS, CUSTOMER_LEVEL_LABELS } from '@/lib/types'
import { getCountryFlag } from '@/lib/utils'
import { exportToCSV } from '@/lib/export-csv'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CustomerKanbanView } from './customer-kanban-view'

export function CustomerListView() {
  const queryClient = useQueryClient()
  const { searchQuery, filters, setFilters, openCustomerForm, selectCustomer } = useCRMStore()
  const [viewMode, setViewMode] = useState<'list' | 'kanban'>('list')
  const [bucket, setBucket] = useState<'all' | 'unclosed' | 'closed' | 'pool'>('all')

  const handlePoolAction = async (e: React.MouseEvent, customerId: string, action: 'claim' | 'release') => {
    e.stopPropagation()
    const res = await fetch('/api/customers/pool', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerId, action }),
    })
    const json = await res.json()
    if (json.success) {
      toast.success(action === 'claim' ? '已认领到我的名下' : '已退回客户公池')
      queryClient.invalidateQueries({ queryKey: ['customers'] })
    } else {
      toast.error(json.error || '操作失败')
    }
  }

  const { data, isLoading } = useQuery({
    queryKey: ['customers', searchQuery, filters, bucket],
    queryFn: () => {
      const params = new URLSearchParams()
      if (searchQuery) params.set('search', searchQuery)
      if (filters.customerLevel) params.set('level', filters.customerLevel)
      if (filters.customerStatus) params.set('status', filters.customerStatus)
      if (filters.customerCountry) params.set('country', filters.customerCountry)
      params.set('bucket', bucket)
      params.set('page', '1')
      params.set('pageSize', '50')
      return fetch(`/api/customers?${params}`).then((r) => r.json())
    },
  })

  const customers = data?.data || []

  const columns = [
    {
      key: 'companyName',
      header: '公司名称',
      sortable: true,
      render: (item: Record<string, unknown>) => {
        const name = item.companyName as string
        const nameEn = item.companyNameEn as string
        const showEn = nameEn && nameEn !== name && !nameEn.startsWith(name + ' ') && !name.startsWith(nameEn + ' ')
        return (
          <div>
            <p className="font-medium">{showEn ? name : name}</p>
            {showEn && <p className="text-xs text-muted-foreground">{nameEn}</p>}
          </div>
        )
      },
    },
    {
      key: 'country',
      header: '国家',
      render: (item: Record<string, unknown>) => (
        <span className="text-sm">{getCountryFlag(item.country as string)} {item.country as string || '-'}</span>
      ),
    },
    {
      key: 'customerLevel',
      header: '级别',
      render: (item: Record<string, unknown>) => (
        <StatusBadge status={item.customerLevel as string} type="customer_level" />
      ),
    },
    {
      key: 'source',
      header: '来源',
      render: (item: Record<string, unknown>) => (
        <span className="text-sm text-muted-foreground">{INQUIRY_SOURCE_LABELS[item.source as keyof typeof INQUIRY_SOURCE_LABELS] || (item.source as string)}</span>
      ),
    },
    {
      key: 'owner',
      header: '负责人',
      render: (item: Record<string, unknown>) => {
        const owner = item.owner as Record<string, unknown> | null
        return <span className="text-sm">{owner?.name as string || '-'}</span>
      },
    },
    {
      key: 'lastContactAt',
      header: '最后联系',
      render: (item: Record<string, unknown>) => (
        <span className="text-sm text-muted-foreground">
          {item.lastContactAt ? format(new Date(item.lastContactAt as string), 'yyyy-MM-dd', { locale: zhCN }) : '-'}
        </span>
      ),
    },
    {
      key: '_count',
      header: '询盘 / 订单',
      render: (item: Record<string, unknown>) => {
        const count = item._count as Record<string, number> | undefined
        return (
          <span className="text-sm font-medium crm-number">
            {count?.inquiries || 0} / {count?.orders || 0}
          </span>
        )
      },
    },
    {
      key: 'poolAction',
      header: '公池操作',
      render: (item: Record<string, unknown>) => {
        const inPool = Boolean(item.isInPool)
        return inPool ? (
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={(e) => handlePoolAction(e, String(item.id), 'claim')}>
            <UserPlus className="h-3.5 w-3.5 mr-1" /> 认领
          </Button>
        ) : (
          <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={(e) => handlePoolAction(e, String(item.id), 'release')}>
            <Undo2 className="h-3.5 w-3.5 mr-1" /> 退公池
          </Button>
        )
      },
    },
  ]

  return (
    <div className="space-y-4">
      {/* GoodJob 风格 4-Tab 客户分层：未成交 / 已成交 / 客户公池 / 全部 */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        {[
          { key: 'all', label: '全部客户' },
          { key: 'unclosed', label: '未成交客户' },
          { key: 'closed', label: '已成交客户' },
          { key: 'pool', label: '客户公池' },
        ].map((tab) => (
          <Button
            key={tab.key}
            size="sm"
            variant={bucket === tab.key ? 'default' : 'ghost'}
            className="h-8 text-xs"
            onClick={() => setBucket(tab.key as 'all' | 'unclosed' | 'closed' | 'pool')}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input placeholder="搜索公司名称、国家..." className="pl-8 h-9" value={searchQuery} onChange={(e) => useCRMStore.getState().setSearchQuery(e.target.value)} />
        </div>
        <Select value={filters.customerLevel || 'all'} onValueChange={(v) => setFilters({ customerLevel: v === 'all' ? undefined : v })}>
          <SelectTrigger className="h-9 w-24">
            <SelectValue placeholder="级别" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部级别</SelectItem>
            <SelectItem value="A">A级</SelectItem>
            <SelectItem value="B">B级</SelectItem>
            <SelectItem value="C">C级</SelectItem>
            <SelectItem value="D">D级</SelectItem>
          </SelectContent>
        </Select>
        <Select value={filters.customerStatus || 'all'} onValueChange={(v) => setFilters({ customerStatus: v === 'all' ? undefined : v })}>
          <SelectTrigger className="h-9 w-24">
            <SelectValue placeholder="状态" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">全部状态</SelectItem>
            <SelectItem value="active">活跃</SelectItem>
            <SelectItem value="inactive">不活跃</SelectItem>
            <SelectItem value="lost">流失</SelectItem>
          </SelectContent>
        </Select>
        {filters.customerCountry && (
          <Button variant="outline" size="sm" onClick={() => setFilters({ customerCountry: undefined })}>
            {getCountryFlag(filters.customerCountry)} {filters.customerCountry}
          </Button>
        )}
        <ToggleGroup type="single" value={viewMode} onValueChange={(v) => { if (v) setViewMode(v as 'list' | 'kanban') }}>
          <ToggleGroupItem value="list" aria-label="列表视图">
            <List className="h-4 w-4" />
          </ToggleGroupItem>
          <ToggleGroupItem value="kanban" aria-label="看板视图">
            <LayoutGrid className="h-4 w-4" />
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="ml-auto flex items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Download className="h-4 w-4 mr-1" /> 导出
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => {
                  if (!customers.length) { toast.info('暂无数据可导出'); return }
                  const csvData = customers.map((item: Record<string, unknown>) => {
                    const owner = item.owner as Record<string, unknown> | null
                    const count = item._count as Record<string, number> | undefined
                    const statusMap: Record<string, string> = { active: '活跃', inactive: '不活跃', lost: '流失' }
                    return {
                      companyName: item.companyName as string,
                      country: item.country as string || '',
                      customerLevel: CUSTOMER_LEVEL_LABELS[item.customerLevel as keyof typeof CUSTOMER_LEVEL_LABELS] || (item.customerLevel as string),
                      source: INQUIRY_SOURCE_LABELS[item.source as keyof typeof INQUIRY_SOURCE_LABELS] || (item.source as string),
                      ownerName: owner?.name as string || '',
                      lastContactAt: item.lastContactAt ? format(new Date(item.lastContactAt as string), 'yyyy-MM-dd') : '',
                      inquiryCount: count?.inquiries || 0,
                      status: statusMap[item.status as string] || (item.status as string),
                    }
                  })
                  exportToCSV(csvData, '客户列表', [
                    { key: 'companyName', label: '公司名称' },
                    { key: 'country', label: '国家' },
                    { key: 'customerLevel', label: '级别' },
                    { key: 'source', label: '来源' },
                    { key: 'ownerName', label: '负责人' },
                    { key: 'lastContactAt', label: '最后联系日期' },
                    { key: 'inquiryCount', label: '询盘数' },
                    { key: 'status', label: '状态' },
                  ])
                  toast.success(`导出成功，共 ${customers.length} 条数据`)
                }}
              >
                <Download className="h-4 w-4 mr-2 text-emerald-600" /> 导出CSV
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" onClick={() => openCustomerForm()}>
            <Plus className="h-4 w-4 mr-1" /> 新建客户
          </Button>
        </div>
      </div>

      {viewMode === 'kanban' ? (
        <CustomerKanbanView />
      ) : (
        <DataTable
          columns={columns}
          data={customers}
          onRowClick={(item) => selectCustomer(item.id as string)}
          isLoading={isLoading && customers.length === 0}
          emptyMessage="暂无客户数据"
          searchValue=""
          onSearchChange={() => {}}
        />
      )}
    </div>
  )
}
