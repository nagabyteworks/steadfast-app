<template>
    <!-- Desktop view -->
    <div class="table-responsive d-none d-md-block">
        <table class="table table-hover">
            <thead>
                <tr>
                    <th scope="col">Select</th>
                    <th scope="col">Lot</th>
                    <th scope="col">Symbol</th>
                    <th scope="col">Qty</th>
                    <th scope="col">Side</th>
                    <th scope="col" class="text-nowrap">SL-LMT</th>
                    <th scope="col" class="text-nowrap">SL</th>
                    <th scope="col">LTP</th>
                    <th scope="col" class="text-nowrap">Target</th>
                    <th scope="col">B.Avg</th>
                    <th scope="col">S.Avg</th>
                    <th scope="col">Realized</th>
                    <th scope="col">Unrealized</th>
                    <th scope="col">Exit</th>
                </tr>
            </thead>
            <tbody>
                <template v-if="sortedPositions.length > 0">
                    <template v-for="position in sortedPositions" :key="`${position.exch}:${position.prd}:${position.tsym}`">
                    <tr :class="{ 'closed-position': Number(position.netqty ?? position.netQty) === 0 }">
                        <td>
                            <label class="d-inline-flex justify-content-center align-items-center">
                                <input type="checkbox" :id="'position-' + position.tsym" :value="position.tsym"
                                    :checked="safeSelectedPositionsSet.has(position.tsym)"
                                    :disabled="position.netqty == 0"
                                    @change="$emit('update:selectedPositionsSet', handleCheckboxChange($event, position.tsym))" />
                            </label>
                        </td>
                        <td>
                            <button v-if="position.netqty != 0" type="button" class="btn btn-outline-secondary btn-xs"
                                :aria-label="expandedSymbols.has(position.tsym) ? 'Hide lot groups' : 'Show lot groups'"
                                :aria-expanded="expandedSymbols.has(position.tsym)"
                                @click="toggleGroups(position.tsym)">{{ expandedSymbols.has(position.tsym) ? 'Hide' : 'Show' }}</button>
                        </td>
                        <td>
                            {{ formatTradingSymbol(position.tsym) }}
                            <small v-if="lotsMismatch(position)" class="d-block text-warning">Lot groups need reconciliation; check broker</small>
                        </td>
                        <td :class="[
                            Number(position.netqty) > 0 ? 'text-success' :
                                Number(position.netqty) < 0 ? 'text-danger' :
                                    'text-secondary'
                        ]">
                            {{ position.netqty }}
                        </td>
                        <td :class="{ 'text-success': Number(position.netqty) > 0, 'text-danger': Number(position.netqty) < 0 }">
                            {{ Number(position.netqty) > 0 ? 'BUY' : Number(position.netqty) < 0 ? 'SELL' : '-' }} </td>
                        <td>-</td>
                        <td>-</td>
                        <td class="text-nowrap"
                            :class="{ 'text-success': parseFloat(String(positionLTPs[position.tsym])) > parseFloat(String(position.totbuyavgprc)), 'text-danger': parseFloat(String(positionLTPs[position.tsym])) < parseFloat(String(position.totbuyavgprc)) }">
                            {{ formatPrice(positionLTPs[position.tsym] ?? position.lp) }}
                        </td>
                        <td>-</td>
                        <td>{{ formatPrice(position.totbuyavgprc) }}</td>
                        <td>{{ formatPrice(position.totsellavgprc) }}</td>
                        <td :class="Number(position.rpnl) > 0 ? 'text-success' : Number(position.rpnl) < 0 ? 'text-danger' : null">
                            {{ formatPrice(position.rpnl) }}
                        </td>
                        <td
                            :class="position.calculatedUrmtom > 0 ? 'text-success' : position.calculatedUrmtom < 0 ? 'text-danger' : null">
                            {{ position.calculatedUrmtom != null ? formatPrice(position.calculatedUrmtom) : '-' }}
                        </td>
                        <td class="text-nowrap">
                            <div v-if="position.netqty != 0" class="d-flex justify-content-end align-items-center">
                                <input v-if="exitableLots(position) > 1" type="number" min="1"
                                    :max="exitableLots(position)" :value="lotsToExit(position)"
                                    class="form-control form-control-sm d-inline-block me-1 py-0 px-1 exit-lots-input"
                                    :aria-label="'Lots to exit for ' + position.tsym" title="Lots to exit"
                                    @change="setLotsToExit(position, $event)" />
                                <button class="btn btn-outline-danger btn-xs"
                                    :title="'Exit ' + lotsToExit(position) + ' lot(s)'"
                                    :disabled="exitableLots(position) < 1"
                                    @click="$emit('exit-position', position, requestedCount(position))">
                                    Exit
                                </button>
                            </div>
                        </td>
                    </tr>
                    <tr v-for="lot in (expandedSymbols.has(position.tsym) ? lotPositionsFor(position) : [])"
                        :key="lot.groupId"
                        class="lot-position-row" :class="{ 'closed-position': lot.remainingQuantity === 0 }">
                        <td></td>
                        <td></td>
                        <td class="ps-4">
                            {{ lotLabel(lot, position) }}
                        </td>
                        <td :class="lot.remainingQuantity > 0 ? 'text-success' : 'text-secondary'">{{ lot.remainingQuantity }}</td>
                        <td :class="{ 'text-success': lot.side === 'BUY', 'text-danger': lot.side === 'SELL' }">{{ lot.side }}</td>
                        <td>
                            <BrokerStopLevel v-if="managed && lot.serverOwned && groupStopVisible(lot, position)"
                                :symbol="position.tsym" :lot-id="lot.lotId" :group-id="lot.groupId"
                                :readonly="slDrafts.has(lot.groupId)"
                                :member-lot-ids="lot.groupLotIds" field="trigger" :sync-trigger="slPrice(lot, position)" />
                            <PendingOrderEditor v-else-if="pendingGroupStop(lot, position)" compact
                                :order="pendingGroupStop(lot, position)" :broker-name="brokerAccount?.brokerName || ''"
                                :readonly="slDrafts.has(lot.groupId)"
                                :sync-trigger="slPrice(lot, position)"
                                :lot-id="lot.serverOwned ? lot.groupLotIds?.[0] || lot.lotId : undefined" />
                            <button v-else-if="lot.remainingQuantity > 0" type="button" class="btn btn-outline-success btn-xs"
                                :aria-label="'Place SL-LMT for group ' + lot.groupId"
                                :disabled="stopBusy(lot, position)"
                                @click="placeStop(lot, position)">+</button>
                        </td>
                        <td>
                            <VirtualStopLevel v-if="managed && lot.serverOwned && lot.remainingQuantity > 0"
                                @editing-change="setSLDraft(lot.groupId, $event)"
                                :lot="lot" :ltp="positionLTPs[position.tsym] ?? position.lp" />
                            <span v-else-if="lot.remainingQuantity > 0">{{ formatPrice(lot.stopLoss) }}</span>
                            <span v-else>-</span>
                        </td>
                        <td class="text-nowrap">{{ formatPrice(positionLTPs[position.tsym] ?? position.lp) }}</td>
                        <td>
                            <VirtualStopLevel v-if="managed && lot.serverOwned && lot.remainingQuantity > 0"
                                :lot="lot" :ltp="positionLTPs[position.tsym] ?? position.lp" level="target" />
                            <span v-else-if="lot.remainingQuantity > 0">{{ formatPrice(lot.target) }}</span>
                            <span v-else>-</span>
                        </td>
                        <td>{{ formatPrice(lot.entryAveragePrice) }}</td>
                        <td>{{ formatPrice(lot.exitAveragePrice) }}</td>
                        <td :class="lot.realizedPnl > 0 ? 'text-success' : lot.realizedPnl < 0 ? 'text-danger' : null"
                            :title="lot.realizedPnl == null ? 'Lot realized P&L is unavailable' : undefined">{{ formatPrice(lot.realizedPnl) }}</td>
                        <td :class="lot.unrealizedPnl > 0 ? 'text-success' : lot.unrealizedPnl < 0 ? 'text-danger' : null"
                            :title="lot.unrealizedPnl == null ? 'Lot price information is unavailable' : undefined">{{ formatPrice(lot.unrealizedPnl) }}</td>
                        <td class="text-nowrap">
                            <div class="d-flex justify-content-end align-items-center">
                            <input v-if="isLotExitable(lot) && groupLotCount(lot, position) > 1"
                                type="number" min="1" :max="groupLotCount(lot, position)"
                                :value="groupLotsToExit(lot, position)"
                                class="form-control form-control-sm d-inline-block me-1 py-0 px-1 exit-lots-input"
                                :aria-label="'Lots to exit for ' + lotLabel(lot, position)"
                                @change="setGroupLotsToExit(lot, position, $event)" />
                            <button v-if="isLotExitable(lot)"
                                class="btn btn-outline-danger btn-xs"
                                @click="$emit('exit-lot', lot, requestedGroupCount(lot, position), Number(position.ls))">
                                Exit
                            </button>
                            <small v-else-if="lot.remainingQuantity > 0" class="text-warning">Exiting…</small>
                            </div>
                        </td>
                    </tr>
                    </template>
                </template>
                <tr v-else>
                    <td colspan="14" class="text-center">
                        No positions on selected broker {{ selectedBroker.brokerName }}
                    </td>
                </tr>
            </tbody>
        </table>
    </div>

    <!-- Mobile view -->
    <div class="d-md-none mt-3">
        <div v-if="sortedPositions.length > 0" class="list-group">
            <div v-for="position in sortedPositions" :key="`${position.exch}:${position.prd}:${position.tsym}`" class="list-group-item bg-color"
                :class="{ 'closed-position': Number(position.netqty ?? position.netQty) === 0 }">
                <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
                    <div class="mobile-position-title">
                        <strong>{{ formatTradingSymbol(position.tsym) }}</strong>
                        <small v-if="lotsMismatch(position)" class="d-block text-warning">Lot groups need reconciliation; check broker</small>
                        <span :class="[
                            'badge ms-2',
                            Number(position.netqty) > 0 ? 'bg-success' : Number(position.netqty) < 0 ? 'bg-danger' : 'bg-secondary'
                        ]">
                            {{ Number(position.netqty) > 0 ? 'BUY' : Number(position.netqty) < 0 ? 'SELL' : 'CLOSED' }} </span>
                    </div>
                    <div>
                        <span :class="[
                            'badge',
                            position.calculatedUrmtom > 0 ? 'bg-success' : 'bg-danger'
                        ]">
                            {{ position.calculatedUrmtom != null ? formatPrice(position.calculatedUrmtom) : '-' }}
                        </span>
                    </div>
                </div>
                <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                    <div class="d-flex align-items-center flex-wrap gap-2">
                        <small>Qty: {{ position.netqty }}</small>
                        <button v-if="position.netqty != 0" type="button" class="btn btn-outline-secondary btn-xs text-nowrap"
                            :aria-label="expandedSymbols.has(position.tsym) ? 'Hide lot groups' : 'Show lot groups'"
                            :aria-expanded="expandedSymbols.has(position.tsym)" @click="toggleGroups(position.tsym)">
                            {{ expandedSymbols.has(position.tsym) ? 'Hide groups' : 'Show groups' }}
                        </button>
                    </div>
                    <div>
                        <small>LTP: {{ formatPrice(positionLTPs[position.tsym] ?? position.lp) }}</small>
                    </div>
                </div>

                <div class="d-flex flex-wrap justify-content-between small text-muted mb-2 gap-2">
                    <span>B.Avg: {{ formatPrice(position.totbuyavgprc) }}</span>
                    <span>S.Avg: {{ formatPrice(position.totsellavgprc) }}</span>
                    <span :class="Number(position.rpnl) > 0 ? 'text-success' : Number(position.rpnl) < 0 ? 'text-danger' : null">
                        Realized: {{ formatPrice(position.rpnl) }}
                    </span>
                </div>

                <div v-if="expandedSymbols.has(position.tsym)"
                    class="lot-mobile-list mb-2">
                    <div v-for="lot in lotPositionsFor(position)" :key="lot.groupId"
                        class="lot-mobile-row rounded px-2 py-2 mb-1" :class="{ 'closed-position': lot.remainingQuantity === 0 }">
                        <div class="d-flex justify-content-between">
                            <strong>{{ lotLabel(lot, position) }}</strong>
                            <span :class="lot.remainingQuantity > 0 ? 'text-success' : 'text-secondary'">
                                Qty {{ lot.remainingQuantity }}
                            </span>
                        </div>
                        <div class="mobile-lot-details small text-muted mt-1">
                            <span>Side: {{ lot.side }}</span>
                            <span>B.Avg: {{ formatPrice(lot.entryAveragePrice) }}</span>
                            <span>S.Avg: {{ formatPrice(lot.exitAveragePrice) }}</span>
                            <span :title="lot.realizedPnl == null ? 'Lot realized P&L is unavailable' : undefined">R.P&amp;L: {{ formatPrice(lot.realizedPnl) }}</span>
                            <span :title="lot.unrealizedPnl == null ? 'Lot price information is unavailable' : undefined">U.P&amp;L: {{ formatPrice(lot.unrealizedPnl) }}</span>
                        </div>
                        <div class="mobile-levels mt-2">
                            <span class="mobile-level-label">SL:</span>
                            <span>
                                <VirtualStopLevel v-if="managed && lot.serverOwned && lot.remainingQuantity > 0"
                                    @editing-change="setSLDraft(lot.groupId, $event)"
                                    :lot="lot" :ltp="positionLTPs[position.tsym] ?? position.lp" />
                                <span v-else-if="lot.remainingQuantity > 0">{{ formatPrice(lot.stopLoss) }}</span>
                                <span v-else>-</span>
                            </span>
                            <span class="mobile-level-label">Target:</span>
                            <span>
                                <VirtualStopLevel v-if="managed && lot.serverOwned && lot.remainingQuantity > 0"
                                    :lot="lot" :ltp="positionLTPs[position.tsym] ?? position.lp" level="target" />
                                <span v-else-if="lot.remainingQuantity > 0">{{ formatPrice(lot.target) }}</span>
                                <span v-else>-</span>
                            </span>
                        </div>
                        <div class="d-flex align-items-center gap-2 mt-2">
                            <BrokerStopLevel v-if="managed && lot.serverOwned && groupStopVisible(lot, position)"
                                :symbol="position.tsym" :lot-id="lot.lotId" :group-id="lot.groupId"
                                :readonly="slDrafts.has(lot.groupId)"
                                :member-lot-ids="lot.groupLotIds" field="trigger" :sync-trigger="slPrice(lot, position)" />
                            <PendingOrderEditor v-else-if="pendingGroupStop(lot, position)" compact
                                :order="pendingGroupStop(lot, position)" :broker-name="brokerAccount?.brokerName || ''"
                                :readonly="slDrafts.has(lot.groupId)"
                                :sync-trigger="slPrice(lot, position)"
                                :lot-id="lot.serverOwned ? lot.groupLotIds?.[0] || lot.lotId : undefined" />
                            <button v-else-if="lot.remainingQuantity > 0" type="button" class="btn btn-outline-success btn-xs text-nowrap"
                                :aria-label="'Place SL-LMT for group ' + lot.groupId"
                                :disabled="stopBusy(lot, position)"
                                @click="placeStop(lot, position)">SL-LMT +</button>
                            <input v-if="isLotExitable(lot) && groupLotCount(lot, position) > 1"
                                type="number" min="1" :max="groupLotCount(lot, position)"
                                :value="groupLotsToExit(lot, position)"
                                class="form-control form-control-sm ms-auto exit-lots-input"
                                :aria-label="'Lots to exit for ' + lotLabel(lot, position)"
                                @change="setGroupLotsToExit(lot, position, $event)" />
                            <button v-if="isLotExitable(lot)" class="btn btn-outline-danger btn-xs"
                                :class="{ 'ms-auto': groupLotCount(lot, position) <= 1 }"
                                @click="$emit('exit-lot', lot, requestedGroupCount(lot, position), Number(position.ls))">Exit</button>
                            <small v-else-if="lot.remainingQuantity > 0" class="text-warning ms-auto">Exiting…</small>
                        </div>
                    </div>
                </div>

                <div v-if="position.netqty != 0" class="d-flex flex-wrap gap-1">
                    <input v-if="exitableLots(position) > 1" type="number" min="1"
                        :max="exitableLots(position)" :value="lotsToExit(position)"
                        class="form-control form-control-sm ms-auto exit-lots-input"
                        :aria-label="'Lots to exit for ' + position.tsym" @change="setLotsToExit(position, $event)" />
                    <button class="btn btn-danger btn-sm" :class="{ 'ms-auto': exitableLots(position) <= 1 }"
                        :disabled="exitableLots(position) < 1"
                        @click="$emit('exit-position', position, requestedCount(position))">
                        Exit
                    </button>
                </div>
            </div>
        </div>
        <div v-else class="text-center p-3">
            No positions on selected broker {{ selectedBroker.brokerName }}
        </div>
    </div>
</template>

<script setup lang="ts">
import type { BrokerAccount, BrokerPosition } from '@/types/domain'
import { positionsWithCalculatedProfit } from '@/composables/usePnlCalculations';
import { computed, reactive, watch, onUnmounted } from 'vue';

const props = defineProps<{
    selectedBroker: BrokerAccount;
    selectedPositionsSet?: Set<string>;
    positions: BrokerPosition[];
}>();

const emit = defineEmits([
    'update:selectedPositionsSet',
    'set-stoploss',
    'remove-stoploss',
    'increase-stoploss',
    'decrease-stoploss',
    'set-target',
    'remove-target',
    'increase-target',
    'decrease-target',
    'edit-stoploss',
    'edit-target',
    'exit-position',
    'set-lot-stoploss',
    'set-lot-target',
    'edit-lot-stoploss',
    'edit-lot-target',
    'exit-lot',
    'place-stop-order',
])


// Formatters
import { formatTradingSymbol, formatPrice } from '@/composables/useFormatters';

// Global State
import { flatOrderBook, shoonyaOrderBook, positionLTPs, selectedBroker as brokerAccount,
    pendingManualStopGroups, manualStopOrderGroupKey } from '@/stores/globalStore'
import BrokerStopLevel from './BrokerStopLevel.vue'
import PendingOrderEditor from './PendingOrderEditor.vue'
import VirtualStopLevel from './VirtualStopLevel.vue'
import { usesServerManagedAccount } from '@/config/profile'
const managed = computed(() => usesServerManagedAccount && props.selectedBroker.brokerName === 'Flattrade')
import { displayedVirtualStop, groupedLotPositionsBySymbol, exitableLotCount, isLotExitable } from '@/composables/useLotPositions'
import { protectionBusy, stopForGroup, stopsFor } from '@/stores/brokerProtection'
import { placeGroupBrokerStop } from '@/composables/useBrokerProtection'

const slDrafts = reactive(new Set<string>())
const setSLDraft = (groupId: string, editing: boolean) => {
    if (editing) slDrafts.add(groupId)
    else slDrafts.delete(groupId)
}
const slPrice = (lot, position) => managed.value && lot.serverOwned
    ? displayedVirtualStop(lot, positionLTPs.value[position.tsym] ?? position.lp) : lot.stopLoss ?? null
const stopBusy = (lot, position) => protectionBusy.value.has(position.tsym) ||
    slDrafts.has(lot.groupId) || lot.virtualTrailPendingStop != null || !isLotExitable(lot) || slPrice(lot, position) == null
const placeStop = (lot, position) => {
    if (stopBusy(lot, position)) return
    const trigger = slPrice(lot, position)
    if (managed.value && lot.serverOwned) void placeGroupBrokerStop(position.tsym, lot.lotId, trigger)
    else emit('place-stop-order', position, lot.remainingQuantity, lot.groupId, trigger)
}

const expandedSymbols = reactive(new Set(props.positions
    .filter(position => Number(position.netqty ?? position.netQty) !== 0)
    .map(position => position.tsym)))
watch(() => props.positions.map(position => position.tsym).join(','), () => {
    for (const position of props.positions) {
        if (Number(position.netqty ?? position.netQty) !== 0) expandedSymbols.add(position.tsym)
    }
})
const closedLotHidden = reactive(new Set<string>())
const closedLotTimers = new Map<string, ReturnType<typeof setTimeout>>()
const closedLotKey = (lot: { symbol?: string; groupId?: string }) =>
    `${lot.symbol || ''}:${lot.groupId || ''}`
watch(() => groupedLotPositionsBySymbol.value, (bySymbol) => {
    for (const lots of Object.values(bySymbol)) {
        for (const lot of lots as Array<{ symbol?: string; groupId?: string; remainingQuantity: number }>) {
            if (Number(lot.remainingQuantity) !== 0) continue
            const key = closedLotKey(lot)
            if (closedLotTimers.has(key) || closedLotHidden.has(key)) continue
            closedLotTimers.set(key, setTimeout(() => {
                closedLotHidden.add(key)
                closedLotTimers.delete(key)
            }, 10_000))
        }
    }
}, { deep: true, immediate: true })
onUnmounted(() => {
    for (const timer of closedLotTimers.values()) clearTimeout(timer)
    closedLotTimers.clear()
})
const toggleGroups = (symbol: string) => {
    if (expandedSymbols.has(symbol)) expandedSymbols.delete(symbol)
    else expandedSymbols.add(symbol)
}


const sortedPositions = computed(() => {
    return [...positionsWithCalculatedProfit.value].sort((a, b) => {
        // First, sort by open/closed status
        if (Number(a.netqty) !== 0 && Number(b.netqty) === 0) return -1
        if (Number(a.netqty) === 0 && Number(b.netqty) !== 0) return 1

        // Then, for open positions, sort by absolute quantity in descending order
        if (Number(a.netqty) !== 0 && Number(b.netqty) !== 0) {
            return Math.abs(Number(b.netqty)) - Math.abs(Number(a.netqty))
        }

        // For closed positions, maintain their original order
        return 0
    })
})

// Compute a safe version of selectedPositionsSet
const safeSelectedPositionsSet = computed(() => props.selectedPositionsSet || new Set<string>());

function handleCheckboxChange(event, tsym) {
    const updatedSet = new Set(safeSelectedPositionsSet.value);
    if (event.target.checked) {
        updatedSet.add(tsym);
    } else {
        updatedSet.delete(tsym);
    }
    return updatedSet;
}

// Lots the user asked to exit per position; defaults to every exitable lot.
const requestedLots = reactive<Record<string, number>>({})
const exitableLots = (position) => exitableLotCount(position)
const lotsToExit = (position) => {
    const max = exitableLots(position)
    const requested = Number(requestedLots[position.tsym] ?? max)
    return Math.min(Math.max(1, Number.isFinite(requested) ? Math.floor(requested) : max), Math.max(1, max))
}
const requestedCount = (position) => requestedLots[position.tsym] == null ? undefined : lotsToExit(position)
const setLotsToExit = (position, event) => {
    requestedLots[position.tsym] = Number(event.target.value)
    event.target.value = String(lotsToExit(position))
}
const requestedGroupLots = reactive<Record<string, number>>({})
const groupKey = (lot, position) => `${position.exch}:${position.prd}:${position.tsym}:${lot.groupId}`
const groupLotCount = (lot, position) => {
    const size = Number(position.ls)
    const quantity = Number(lot.remainingQuantity)
    return Number.isSafeInteger(size) && size > 0 && Number.isSafeInteger(quantity) &&
        quantity > 0 && quantity % size === 0 ? quantity / size : 0
}
const groupLotsToExit = (lot, position) => {
    const max = groupLotCount(lot, position)
    const value = Number(requestedGroupLots[groupKey(lot, position)] ?? max)
    return Math.min(Math.max(1, Number.isFinite(value) ? Math.floor(value) : max), max)
}
const requestedGroupCount = (lot, position) => {
    const max = groupLotCount(lot, position)
    const key = groupKey(lot, position)
    return max > 0 && requestedGroupLots[key] != null && groupLotsToExit(lot, position) < max
        ? groupLotsToExit(lot, position) : undefined
}
const setGroupLotsToExit = (lot, position, event) => {
    requestedGroupLots[groupKey(lot, position)] = Number(event.target.value)
    event.target.value = String(groupLotsToExit(lot, position))
}

const lotPositionsFor = (position) => (groupedLotPositionsBySymbol.value[position.tsym] || []).filter(lot =>
    (!lot.exchange || lot.exchange === position.exch) && (!lot.productType || lot.productType === position.prd) &&
    (Number(lot.remainingQuantity) !== 0 || !closedLotHidden.has(closedLotKey(lot))))
const anyGroupStop = (lot, position) => {
    if (!lot?.groupId) return null
    const members = new Set(lot.groupLotIds || [])
    return stopForGroup(position.tsym, lot.groupId) ||
        stopsFor(position.tsym).find(item => members.has(item.lotId))
}
const groupStopVisible = (lot, position) => {
    return anyGroupStop(lot, position)
}
const pendingGroupStop = (lot, position) => {
    if (!lot?.groupId) return null
    const broker = brokerAccount.value?.brokerName
    const account = brokerAccount.value?.clientId
    if (!account) return null
    const orders = broker === 'Flattrade' ? flatOrderBook.value : broker === 'Shoonya' ? shoonyaOrderBook.value : []
    return orders.find(order =>
        String(order.tsym || '') === position.tsym &&
        String(order.prctyp || '').toUpperCase() === 'SL-LMT' &&
        ['OPEN', 'PENDING', 'TRIGGER_PENDING', 'PARTIALLY FILLED'].includes(String(order.status || '').toUpperCase()) &&
        pendingManualStopGroups.value[
            manualStopOrderGroupKey(broker, account, String(order.norenordno || ''))
        ] === lot.groupId
    ) || null
}
const lotsMismatch = (position) => managed.value && Number(position.netqty) !== 0 &&
    lotPositionsFor(position).reduce((sum, lot) => sum + Number(lot.remainingQuantity || 0), 0) !==
        Math.abs(Number(position.netqty))
const lotNumber = (lot, position) => {
    const lots = lotPositionsFor(position)
    return Math.max(1, lots.findIndex((item) => item.groupId === lot.groupId) + 1)
}
const lotLabel = (lot, position) => {
    const remaining = Number((lot.lotCount * lot.remainingQuantity / lot.quantity).toFixed(2))
    const count = lot.remainingQuantity === lot.quantity ? lot.lotCount : `${remaining} / ${lot.lotCount}`
    return `${lot.legacy ? 'Parent / carry-forward' : `Group ${lotNumber(lot, position)}`} · ${count} lot(s)`
}
</script>

<style scoped>
.closed-position {
    opacity: 0.45;
}

.closed-position .closed-position {
    opacity: 1;
}

.btn-xs {
    padding: 0 0.35rem;
    font-size: 0.7rem;
    line-height: 1.3;
}

.lot-position-row {
    --bs-table-bg: rgba(255, 255, 255, 0.035);
}

.lot-position-row td {
    border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.overridden-level {
    text-decoration: line-through;
    opacity: 0.55;
}

.exit-lots-input {
    width: 3.5rem;
}

.lot-mobile-row {
    background: rgba(255, 255, 255, 0.035);
    border: 1px solid rgba(255, 255, 255, 0.08);
}

.mobile-position-title {
    min-width: 0;
    overflow-wrap: anywhere;
}

.mobile-lot-details {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: .25rem .5rem;
}

.mobile-levels {
    display: grid;
    grid-template-columns: 3.5rem minmax(0, 1fr);
    align-items: center;
    gap: .4rem;
}
</style>
