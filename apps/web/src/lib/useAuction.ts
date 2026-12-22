import { useQuery } from '@tanstack/react-query'
import { useParams } from 'react-router'
import { api } from './api'
import type { Auction } from './types'

/** The auction in the current URL (/auctions/:auctionId/...). */
export function useAuction() {
  const { auctionId = '' } = useParams()
  const query = useQuery({ queryKey: ['auction', auctionId], queryFn: () => api.get<Auction>(`/auctions/${auctionId}`), enabled: !!auctionId })
  return { auctionId, auction: query.data, ...query }
}
