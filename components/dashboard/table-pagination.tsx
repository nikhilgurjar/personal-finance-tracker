"use client"

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export const PAGE_SIZE_OPTIONS = [5, 10, 25, 50, 100] as const

interface TablePaginationProps {
  currentPage: number
  totalPages: number
  rowsPerPage: number
  totalItems: number
  hasMore?: boolean
  isLoadingMore?: boolean
  isFiltered?: boolean
  onPageChange: (page: number) => void
  onRowsPerPageChange: (rowsPerPage: number) => void
  onLoadAll?: () => void
}

export function TablePagination({
  currentPage,
  totalPages,
  rowsPerPage,
  totalItems,
  hasMore = false,
  isLoadingMore = false,
  isFiltered = false,
  onPageChange,
  onRowsPerPageChange,
  onLoadAll,
}: TablePaginationProps) {
  if (totalItems === 0 && !hasMore) return null

  const start = totalItems === 0 ? 0 : (currentPage - 1) * rowsPerPage + 1
  const end = Math.min(currentPage * rowsPerPage, totalItems)

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-2 py-1 text-xs">
      <div className="flex items-center gap-2 flex-wrap justify-center sm:justify-start">
        <p className="text-muted-foreground font-semibold text-[11px] sm:text-xs">
          Showing {start}–{end} of {totalItems} entries
        </p>
        {hasMore && isFiltered && onLoadAll && (
          <Button
            variant="link"
            size="xs"
            disabled={isLoadingMore}
            onClick={onLoadAll}
            className="h-auto p-0 text-[11px] font-semibold text-primary"
          >
            {isLoadingMore ? "Loading..." : "Load all to search everything"}
          </Button>
        )}
      </div>

      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-muted-foreground font-medium text-[11px] sm:text-xs">Show</span>
          <Select
            value={String(rowsPerPage)}
            onValueChange={(val: string) => onRowsPerPageChange(Number(val))}
          >
            <SelectTrigger size="sm" className="h-7 w-[68px] text-xs bg-background px-2">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {PAGE_SIZE_OPTIONS.map((size) => (
                <SelectItem key={size} value={String(size)} className="text-xs">
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-xs"
              disabled={currentPage === 1 || isLoadingMore}
              onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="font-bold px-2 min-w-[44px] text-center">
              {isLoadingMore ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin inline" />
              ) : (
                `${currentPage} / ${totalPages}`
              )}
            </span>
            <Button
              variant="outline"
              size="icon-xs"
              disabled={currentPage === totalPages || isLoadingMore}
              onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
