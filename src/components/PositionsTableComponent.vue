<template>
    <!-- Desktop view -->
    <div class="table-responsive d-none d-md-block">
        <table class="table table-hover">
            <thead>
                <tr>
                    <th scope="col">Select</th>
                    <th scope="col">Lot-wise</th>
                    <th scope="col">Symbol</th>
                    <th scope="col">Qty</th>
                    <th scope="col">Side</th>
                    <th scope="col" style="width: 1%;">TSL / SL</th>
                    <th scope="col">LTP</th>
                    <th scope="col" style="width: 1%;">Target</th>
                    <th scope="col">Target trailing</th>
                    <th scope="col">B.Avg</th>
                    <th scope="col">S.Avg</th>
                    <th scope="col">Realized</th>
                    <th scope="col">Unrealized</th>
                    <th scope="col">Exit</th>
                </tr>
            </thead>
            <tbody>
                <template v-if="sortedPositions.length > 0">
                    <template v-for="position in sortedPositions" :key="position.tsym">
                    <tr>
                        <td>
                            <button v-if="lotPositionsFor(position).length"
                                type="button"
                                class="btn btn-link btn-xs text-white p-0 me-1 lot-expand-toggle"
                                style="position: relative; z-index: 3;"
                                :aria-expanded="expandedPositionSymbols.has(position.tsym)"
                                :aria-label="expandedPositionSymbols.has(position.tsym) ? 'Collapse lots' : 'Expand lots'"
                                @click="toggleExpandedPosition(position.tsym)">
                                {{ expandedPositionSymbols.has(position.tsym) ? '▼' : '▶' }}
                            </button>
                            <label class="d-inline-flex justify-content-center align-items-center">
                                <input type="checkbox" :id="'position-' + position.tsym" :value="position.tsym"
                                    :checked="safeSelectedPositionsSet.has(position.tsym)"
                                    :disabled="position.netqty == 0"
                                    @change="$emit('update:selectedPositionsSet', handleCheckboxChange($event, position.tsym))" />
                            </label>
                        </td>
                        <td>
                            <button v-if="managed && position.netqty != 0" type="button" class="btn btn-outline-secondary btn-xs"
                                aria-label="Lot-wise" :aria-pressed="lotWiseSymbols.has(position.tsym)"
                                :disabled="modeLocked(position.tsym)" :title="modeTitle(position.tsym)"
                                @click="changeLotWise(position.tsym)">{{ lotWiseSymbols.has(position.tsym) ? 'On' : 'Off' }}</button>
                        </td>
                        <td>
                            {{ formatTradingSymbol(position.tsym) }}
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
                        <td v-if="managed && position.netqty != 0 && ownsParent(position.tsym)"><BrokerStopLevel :symbol="position.tsym" field="trigger" /></td>
                        <td v-else-if="position.netqty != 0">
                            <!-- SL & TSL -->
                            <div class="row" style="height: 24px;">
                                <div class="col-12" v-if="trailingStoplosses[position.tsym] !== null">
                                    <div class="d-flex align-items-center">
                                        <span class="me-1 small">TSL:</span>
                                        <EditableRiskValue :value="trailingStoplosses[position.tsym]"
                                            bgClass="bg-danger text-white rounded"
                                            @commit="(price) => $emit('edit-stoploss', position, price)" />
                                    </div>
                                </div>
                                <div class="col-12" v-else-if="stoplosses[position.tsym] !== null">
                                    <div class="btn-group" role="group">
                                        <button class="btn btn-outline-danger btn-xs"
                                            @click="$emit('decrease-stoploss', position)">
                                            -
                                        </button>
                                        <EditableRiskValue :value="stoplosses[position.tsym]"
                                            @commit="(price) => $emit('edit-stoploss', position, price)" />
                                        <button class="btn btn-outline-success btn-xs"
                                            @click="$emit('increase-stoploss', position)">
                                            +
                                        </button>
                                    </div>
                                </div>
                                <div v-else>-</div>
                            </div>
                            <div class="btn-group mt-1" role="group">
                                <button class="btn btn-outline btn-xs"
                                    v-if="trailingStoplosses[position.tsym] === null && stoplosses[position.tsym] === null"
                                    @click="$emit('set-stoploss', position, 'static')">
                                    ➕
                                </button>
                                <button class="btn btn-outline btn-xs"
                                    v-if="trailingStoplosses[position.tsym] !== null || stoplosses[position.tsym] !== null"
                                    :class="{ active: trailingStoplosses[position.tsym] !== null }"
                                    :disabled="targetTrailing[position.tsym]"
                                    @click="$emit('set-stoploss', position, trailingStoplosses[position.tsym] !== null ? 'convert_to_sl' : 'convert_to_tsl')">
                                    {{ trailingStoplosses[position.tsym] !== null ? 'S' : 'T' }}
                                </button>
                                <button
                                    v-if="trailingStoplosses[position.tsym] !== null || stoplosses[position.tsym] !== null"
                                    class="btn btn-outline btn-xs" @click="$emit('remove-stoploss', position)">
                                    ❌
                                </button>
                            </div>
                        </td>
                        <td v-else>-</td>
                        <td style="width: 80px;"
                            :class="{ 'text-success': parseFloat(String(positionLTPs[position.tsym])) > parseFloat(String(position.totbuyavgprc)), 'text-danger': parseFloat(String(positionLTPs[position.tsym])) < parseFloat(String(position.totbuyavgprc)) }">
                            {{ formatPrice(positionLTPs[position.tsym] ?? position.lp) }}
                        </td>
                        <td v-if="managed && position.netqty != 0 && ownsParent(position.tsym)"><BrokerStopLevel :symbol="position.tsym" field="target" /></td>
                        <td v-else-if="position.netqty != 0">
                            <!-- TG -->
                            <div class="row" style="height: 24px;">
                                <div class="col-12" v-if="targets[position.tsym] !== null">
                                    <div class="btn-group" role="group">
                                        <button class="btn btn-outline-danger btn-xs"
                                            @click="$emit('decrease-target', position)">
                                            -
                                        </button>
                                        <EditableRiskValue :value="targets[position.tsym]" bgClass="bg-success text-white"
                                            @commit="(price) => $emit('edit-target', position, price)" />
                                        <button class="btn btn-outline-success btn-xs"
                                            @click="$emit('increase-target', position)">
                                            +
                                        </button>
                                    </div>
                                </div>
                                <div v-else>-</div>
                            </div>
                            <div class="btn-group mt-1" role="group">
                                <button class="btn btn-outline btn-xs" v-if="targets[position.tsym] === null"
                                    @click="$emit('set-target', position)">
                                    ➕
                                </button>
                                <button class="btn btn-outline btn-xs" v-if="targets[position.tsym] !== null"
                                    @click="$emit('remove-target', position)">
                                    ❌
                                </button>
                            </div>
                        </td>
                        <td v-else>-</td>
                        <td><BrokerTrailControl v-if="managed && position.netqty != 0" :symbol="position.tsym" /></td>
                        <td>{{ formatPrice(position.totbuyavgprc) }}</td>
                        <td>{{ formatPrice(position.totsellavgprc) }}</td>
                        <td :class="position.rpnl > 0 ? 'text-success' : position.rpnl < 0 ? 'text-danger' : null">
                            {{ formatPrice(position.rpnl) }}
                        </td>
                        <td
                            :class="position.calculatedUrmtom > 0 ? 'text-success' : position.calculatedUrmtom < 0 ? 'text-danger' : null">
                            {{ position.calculatedUrmtom != null ? formatPrice(position.calculatedUrmtom) : '-' }}
                        </td>
                        <td style="white-space: nowrap;">
                            <template v-if="position.netqty != 0">
                                <input v-if="exitableLots(position) > 1" type="number" min="1"
                                    :max="exitableLots(position)" :value="lotsToExit(position)"
                                    class="form-control form-control-sm d-inline-block me-1 py-0 px-1 exit-lots-input"
                                    :aria-label="'Lots to exit for ' + position.tsym" title="Lots to exit"
                                    @change="setLotsToExit(position, $event)" />
                                <button class="btn btn-outline-danger btn-xs"
                                    :title="'Exit ' + lotsToExit(position) + ' lot(s)'"
                                    :disabled="exitableLots(position) < 1"
                                    @click="$emit('exit-position', position, requestedCount(position))">
                                    Exit ✖
                                </button>
                            </template>
                        </td>
                    </tr>
                    <tr v-for="lot in (expandedPositionSymbols.has(position.tsym) ? lotPositionsFor(position) : [])"
                        :key="lot.lotId"
                        class="lot-position-row">
                        <td></td>
                        <td></td>
                        <td class="ps-4">
                            {{ lot.legacy ? 'Carried-forward lot' : 'Lot ' + lotNumber(lot, position) }}
                            <small v-if="lot.entryOrderId" class="d-block text-secondary">{{ lot.entryOrderId }}</small>
                        </td>
                        <td :class="lot.remainingQuantity > 0 ? 'text-success' : 'text-secondary'">{{ lot.remainingQuantity }}</td>
                        <td :class="{ 'text-success': lot.side === 'BUY', 'text-danger': lot.side === 'SELL' }">{{ lot.side }}</td>
                        <td>
                            <BrokerStopLevel v-if="managed && lot.remainingQuantity > 0 && ownsLot(position.tsym, lot.lotId)" :symbol="position.tsym" :lot-id="lot.lotId" field="trigger" />
                            <template v-else-if="lot.remainingQuantity > 0">
                                <button v-if="lot.stopLoss == null"
                                    class="btn btn-outline btn-xs" :disabled="!isLotExitable(lot)"
                                    @click="$emit('set-lot-stoploss', lot)">Set SL</button>
                                <EditableRiskValue v-else :value="lot.stopLoss"
                                    :class="{ 'overridden-level': parentOverrides(position.tsym).stopLoss }"
                                    :title="overrideTitle(position, 'stop-loss')"
                                    @commit="(price) => $emit('edit-lot-stoploss', lot, price)" />
                            </template>
                            <span v-else>-</span>
                        </td>
                        <td>{{ formatPrice(positionLTPs[position.tsym] ?? position.lp) }}</td>
                        <td>
                            <BrokerStopLevel v-if="managed && lot.remainingQuantity > 0 && ownsLot(position.tsym, lot.lotId)" :symbol="position.tsym" :lot-id="lot.lotId" field="target" />
                            <template v-else-if="lot.remainingQuantity > 0">
                                <button v-if="lot.target == null"
                                    class="btn btn-outline btn-xs" :disabled="!isLotExitable(lot)"
                                    @click="$emit('set-lot-target', lot)">Set Target</button>
                                <EditableRiskValue v-else :value="lot.target" bgClass="bg-success text-white"
                                    :class="{ 'overridden-level': parentOverrides(position.tsym).target }"
                                    :title="overrideTitle(position, 'target')"
                                    @commit="(price) => $emit('edit-lot-target', lot, price)" />
                            </template>
                            <span v-else>-</span>
                        </td>
                        <td><BrokerTrailControl v-if="managed && lotWiseSymbols.has(position.tsym) && lot.remainingQuantity > 0"
                            :symbol="position.tsym" :lot="lot" /></td>
                        <td>{{ formatPrice(lot.entryAveragePrice) }}</td>
                        <td>{{ formatPrice(lot.exitAveragePrice) }}</td>
                        <td :class="lot.realizedPnl > 0 ? 'text-success' : lot.realizedPnl < 0 ? 'text-danger' : null">{{ formatPrice(lot.realizedPnl) }}</td>
                        <td :class="lot.unrealizedPnl > 0 ? 'text-success' : lot.unrealizedPnl < 0 ? 'text-danger' : null">{{ formatPrice(lot.unrealizedPnl) }}</td>
                        <td>
                            <button v-if="isLotExitable(lot)"
                                class="btn btn-outline-danger btn-xs"
                                @click="$emit('exit-lot', lot)">
                                Exit Lot
                            </button>
                            <small v-else-if="lot.remainingQuantity > 0" class="text-warning">Exiting…</small>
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
            <div v-for="position in sortedPositions" :key="position.tsym" class="list-group-item bg-color">
                <div class="d-flex justify-content-between align-items-center mb-2">
                    <div>
                        <button v-if="lotPositionsFor(position).length"
                            type="button"
                            class="btn btn-link btn-xs text-white p-0 me-1"
                            :aria-expanded="expandedPositionSymbols.has(position.tsym)"
                            :aria-label="expandedPositionSymbols.has(position.tsym) ? 'Collapse lots mobile' : 'Expand lots mobile'"
                            @click="toggleExpandedPosition(position.tsym)">
                            {{ expandedPositionSymbols.has(position.tsym) ? '▼' : '▶' }}
                        </button>
                        <strong>{{ formatTradingSymbol(position.tsym) }}</strong>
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
                <div class="d-flex justify-content-between align-items-center mb-2">
                    <div>
                        <small>Qty: {{ position.netqty }}</small>
                        <button v-if="managed && position.netqty != 0" type="button" class="btn btn-outline-secondary btn-xs ms-2"
                            aria-label="Lot-wise" :aria-pressed="lotWiseSymbols.has(position.tsym)" :disabled="modeLocked(position.tsym)"
                            :title="modeTitle(position.tsym)" @click="changeLotWise(position.tsym)">
                            Lot-wise: {{ lotWiseSymbols.has(position.tsym) ? 'On' : 'Off' }}
                        </button>
                    </div>
                    <div>
                        <small>LTP: {{ formatPrice(positionLTPs[position.tsym] ?? position.lp) }}</small>
                    </div>
                </div>

                <div class="d-flex flex-wrap justify-content-between small text-muted mb-2 gap-2">
                    <span>B.Avg: {{ formatPrice(position.totbuyavgprc) }}</span>
                    <span>S.Avg: {{ formatPrice(position.totsellavgprc) }}</span>
                    <span :class="position.rpnl > 0 ? 'text-success' : position.rpnl < 0 ? 'text-danger' : null">
                        Realized: {{ formatPrice(position.rpnl) }}
                    </span>
                </div>

                <div v-if="expandedPositionSymbols.has(position.tsym)"
                    class="lot-mobile-list mb-2">
                    <div v-for="lot in lotPositionsFor(position)" :key="lot.lotId"
                        class="lot-mobile-row rounded px-2 py-2 mb-1">
                        <div class="d-flex justify-content-between">
                            <strong>{{ lot.legacy ? 'Carried-forward lot' : 'Lot ' + lotNumber(lot, position) }}</strong>
                            <span :class="lot.remainingQuantity > 0 ? 'text-success' : 'text-secondary'">
                                Qty {{ lot.remainingQuantity }}
                            </span>
                        </div>
                        <div class="d-flex flex-wrap gap-2 small text-muted mt-1">
                            <span>Side: {{ lot.side }}</span>
                            <span>B.Avg: {{ formatPrice(lot.entryAveragePrice) }}</span>
                            <span>S.Avg: {{ formatPrice(lot.exitAveragePrice) }}</span>
                            <span>R.P&amp;L: {{ formatPrice(lot.realizedPnl) }}</span>
                            <span>U.P&amp;L: {{ formatPrice(lot.unrealizedPnl) }}</span>
                        </div>
                        <div v-if="lot.remainingQuantity > 0" class="d-flex gap-1 mt-2">
                            <template v-if="managed && ownsLot(position.tsym, lot.lotId)">
                                SL: <BrokerStopLevel :symbol="position.tsym" :lot-id="lot.lotId" field="trigger" />
                                Target: <BrokerStopLevel :symbol="position.tsym" :lot-id="lot.lotId" field="target" />
                            </template>
                            <template v-else>
                            <button class="btn btn-outline btn-xs"
                                v-if="lot.stopLoss == null" :disabled="!isLotExitable(lot)"
                                @click="$emit('set-lot-stoploss', lot)">Set SL</button>
                            <EditableRiskValue v-else :value="lot.stopLoss"
                                :class="{ 'overridden-level': parentOverrides(position.tsym).stopLoss }"
                                :title="overrideTitle(position, 'stop-loss')"
                                @commit="(price) => $emit('edit-lot-stoploss', lot, price)" />
                            <button class="btn btn-outline btn-xs"
                                v-if="lot.target == null" :disabled="!isLotExitable(lot)"
                                @click="$emit('set-lot-target', lot)">Set Target</button>
                            <EditableRiskValue v-else :value="lot.target" bgClass="bg-success text-white"
                                :class="{ 'overridden-level': parentOverrides(position.tsym).target }"
                                :title="overrideTitle(position, 'target')"
                                @commit="(price) => $emit('edit-lot-target', lot, price)" />
                            </template>
                            <BrokerTrailControl v-if="managed && lotWiseSymbols.has(position.tsym)" :symbol="position.tsym" :lot="lot" />
                            <button v-if="isLotExitable(lot)" class="btn btn-outline-danger btn-xs ms-auto"
                                @click="$emit('exit-lot', lot)">Exit Lot</button>
                            <small v-else class="text-warning ms-auto">Exiting…</small>
                        </div>
                    </div>
                </div>

                <!-- SL, TSL & Target -->
                <div v-if="position.netqty != 0" class="d-flex flex-wrap align-items-center gap-2 mb-2">
                    <template v-if="managed && ownsParent(position.tsym)">
                        SL: <BrokerStopLevel :symbol="position.tsym" field="trigger" />
                        Target: <BrokerStopLevel :symbol="position.tsym" field="target" />
                    </template>
                    <template v-else>
                    <div v-if="trailingStoplosses[position.tsym] !== null" class="d-flex align-items-center">
                        <span class="me-1 small">TSL</span>
                        <div class="btn-group btn-group-sm">
                            <EditableRiskValue :value="trailingStoplosses[position.tsym]"
                                bgClass="bg-danger text-white rounded"
                                @commit="(price) => $emit('edit-stoploss', position, price)" />
                        </div>
                    </div>
                    <div v-else-if="stoplosses[position.tsym] !== null" class="btn-group btn-group-sm" role="group">
                        <button class="btn btn-outline-danger btn-xs" @click="$emit('decrease-stoploss', position)">-</button>
                        <EditableRiskValue :value="stoplosses[position.tsym]"
                            @commit="(price) => $emit('edit-stoploss', position, price)" />
                        <button class="btn btn-outline-danger btn-xs" @click="$emit('increase-stoploss', position)">+</button>
                    </div>
                    <button v-else class="btn btn-outline-danger btn-sm" @click="$emit('set-stoploss', position, 'static')">
                        Set SL
                    </button>

                    <div v-if="targets[position.tsym] !== null" class="btn-group btn-group-sm" role="group">
                        <button class="btn btn-outline-success btn-xs" @click="$emit('decrease-target', position)">-</button>
                        <EditableRiskValue :value="targets[position.tsym]" bgClass="bg-success text-white"
                            @commit="(price) => $emit('edit-target', position, price)" />
                        <button class="btn btn-outline-success btn-xs" @click="$emit('increase-target', position)">+</button>
                    </div>
                    <button v-else class="btn btn-outline-success btn-sm" @click="$emit('set-target', position)">
                        Set Target
                    </button>
                    </template>
                    <BrokerTrailControl v-if="managed" :symbol="position.tsym" />
                </div>

                <div v-if="position.netqty != 0" class="d-flex flex-wrap gap-1">
                    <template v-if="!managed || !ownsParent(position.tsym)">
                    <button class="btn btn-outline-secondary btn-sm"
                        v-if="trailingStoplosses[position.tsym] !== null || stoplosses[position.tsym] !== null"
                        :class="{ active: trailingStoplosses[position.tsym] !== null }" title="Trailing stop-loss"
                        :disabled="targetTrailing[position.tsym]"
                        @click="$emit('set-stoploss', position, trailingStoplosses[position.tsym] !== null ? 'convert_to_sl' : 'convert_to_tsl')">
                        TSL
                    </button>
                    <button class="btn btn-outline-secondary btn-sm"
                        v-if="trailingStoplosses[position.tsym] !== null || stoplosses[position.tsym] !== null"
                        @click="$emit('remove-stoploss', position)">
                        Remove SL
                    </button>
                    <button class="btn btn-outline-secondary btn-sm" v-if="targets[position.tsym] !== null"
                        @click="$emit('remove-target', position)">
                        Remove Target
                    </button>
                    </template>
                    <input v-if="exitableLots(position) > 1" type="number" min="1"
                        :max="exitableLots(position)" :value="lotsToExit(position)"
                        class="form-control form-control-sm ms-auto exit-lots-input"
                        :aria-label="'Lots to exit for ' + position.tsym" @change="setLotsToExit(position, $event)" />
                    <button class="btn btn-danger btn-sm" :class="{ 'ms-auto': exitableLots(position) <= 1 }"
                        :disabled="exitableLots(position) < 1"
                        @click="$emit('exit-position', position, requestedCount(position))">
                        Exit ✖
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
import { computed, reactive, type Ref } from 'vue';

const props = defineProps<{
    selectedBroker: BrokerAccount;
    selectedPositionsSet?: Set<string>;
    positions: BrokerPosition[];
}>();

defineEmits([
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
])


// Formatters
import { formatTradingSymbol, formatPrice } from '@/composables/useFormatters';

// Global State
import {
    positionLTPs, stoplosses as stoplossMirror, targets as targetMirror,
    trailingStoplosses as trailingStoplossMirror, riskRules, riskSyncAvailable
} from '@/stores/globalStore'
import EditableRiskValue from './EditableRiskValue.vue'
import BrokerTrailControl from './BrokerTrailControl.vue'
import BrokerStopLevel from './BrokerStopLevel.vue'
import { usesServerManagedAccount } from '@/config/profile'
import { lotWiseSymbols, ownsLot, ownsParent, protectionBusy, stopsFor } from '@/stores/brokerProtection'
import { changeLotWise } from '@/composables/useBrokerProtection'
const managed = computed(() => usesServerManagedAccount && props.selectedBroker.brokerName === 'Flattrade')
const modeLocked = (symbol) => !riskSyncAvailable.value || protectionBusy.value.has(symbol) || stopsFor(symbol).length > 0
const modeTitle = (symbol) => stopsFor(symbol).length ? 'Disable outstanding broker stops before switching modes.' : 'Manage protection independently for each lot.'

// The mirrors only get an entry for a symbol on the next rule sync, so a freshly opened position
// reads as undefined. Treat that as "no level" so the add buttons show up immediately.
const withNullDefault = (mirror: Ref<Record<string, number | null>>) =>
    computed(() => new Proxy(mirror.value, { get: (levels, tsym: string) => levels[tsym] ?? null }))
const stoplosses = withNullDefault(stoplossMirror)
const targets = withNullDefault(targetMirror)
const trailingStoplosses = withNullDefault(trailingStoplossMirror)
import {
    lotPositionsBySymbol, expandedPositionSymbols, toggleExpandedPosition, exitableLotCount, isLotExitable, parentOverrides
} from '@/composables/useLotPositions'
const targetTrailing = computed(() =>
    Object.fromEntries(Object.entries(riskRules.value).map(([tsym, rule]) => [tsym, rule.status === 'armed' && rule.mode === 'target_trail'])))


const sortedPositions = computed(() => {
    return [...positionsWithCalculatedProfit.value].map((position) => {
        const lots = lotPositionsFor(position)
        if (!lots.length) return position
        const remainingQty = lots.reduce((sum, lot) => sum + Number(lot.remainingQuantity || 0), 0)
        const buyValue = lots.reduce((sum, lot) => sum +
            Number(lot.entryAveragePrice || 0) * Number(lot.remainingQuantity || 0), 0)
        const sellLots = lots.filter((lot) => Number(lot.exitAveragePrice) > 0)
        const sellQty = sellLots.reduce((sum, lot) => sum +
            (Number(lot.quantity || 0) - Number(lot.remainingQuantity || 0)), 0)
        const sellValue = sellLots.reduce((sum, lot) => sum +
            Number(lot.exitAveragePrice || 0) *
            (Number(lot.quantity || 0) - Number(lot.remainingQuantity || 0)), 0)
        return {
            ...position,
            netqty: position.netqty ?? position.netQty,
            totbuyavgprc: remainingQty ? (buyValue / remainingQty).toFixed(2) : position.totbuyavgprc,
            totsellavgprc: sellQty ? (sellValue / sellQty).toFixed(2) : position.totsellavgprc,
            rpnl: lots.reduce((sum, lot) => sum + Number(lot.realizedPnl || 0), 0),
            calculatedUrmtom: lots.reduce((sum, lot) => sum + Number(lot.unrealizedPnl || 0), 0)
        }
    }).sort((a, b) => {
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

const overrideTitle = (position, kind) => parentOverrides(position.tsym)[kind === 'target' ? 'target' : 'stopLoss']
    ? `Overridden by the position-level ${kind}; this lot's ${kind} is not used while it is set`
    : 'Click to edit'

const lotPositionsFor = (position) => lotPositionsBySymbol.value[position.tsym] || []
const lotNumber = (lot, position) => {
    const lots = lotPositionsFor(position)
    return Math.max(1, lots.findIndex((item) => item.lotId === lot.lotId) + 1)
}
</script>

<style scoped>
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

.lot-expand-toggle {
    min-width: 1.25rem;
}

.lot-mobile-row {
    background: rgba(255, 255, 255, 0.035);
    border: 1px solid rgba(255, 255, 255, 0.08);
}
</style>
