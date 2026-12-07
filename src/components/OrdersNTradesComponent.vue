<template>
    <!-- Desktop view -->
    <div class="table-responsive d-none d-md-block">
        <table class="table table-hover">
            <thead>
                <tr>
                    <th scope="col">Type</th>
                    <th scope="col">Side</th>
                    <th scope="col">Details</th>
                    <th scope="col">Qty</th>
                    <th scope="col">Price</th>
                    <th scope="col">Time</th>
                    <th scope="col">Status & Reason</th>
                    <th scope="col">Actions</th>
                </tr>
            </thead>
            <tbody>
                <template v-if="displayedItems.length">
                    <template v-for="(item, index) in displayedItems" :key="`${item.norenordno}-${index}`">
                        <tr v-if="item.order && (item.order.status !== 'COMPLETE' || !item.trade)">
                            <td>Order</td>
                            <td :class="transactionSideClass(item.order.trantype)">{{ formatTranType(item.order.trantype) }}</td>
                            <td>
                                {{ item.order.norenordno }}
                                <br />
                                {{ formatTradingSymbol(item.order.tsym) }}
                            </td>
                            <td>{{ item.order.qty }}</td>
                            <td>{{ item.order.prc }}</td>
                            <td>{{ formatTime(item.order.norentm) }}</td>
                            <td :class="{
                                'text-danger': item.order.status === 'REJECTED',
                                'text-warning': isPendingOrder(item.order.status)
                            }">
                                {{ item.order.status }} {{ item.order.rejreason }}
                            </td>
                            <td><PendingOrderEditor v-if="isPendingOrder(item.order.status)"
                                :order="item.order" :broker-name="selectedBroker.brokerName" /></td>
                        </tr>
                        <tr v-if="item.trade && !props.pendingOnly">
                            <td>Trade</td>
                            <td :class="transactionSideClass(item.trade.trantype)">{{ formatTranType(item.trade.trantype) }}</td>
                            <td>
                                {{ item.trade.norenordno }}
                                <br />
                                {{ formatTradingSymbol(item.trade.tsym) }}
                            </td>
                            <td>{{ item.trade.flqty ?? item.trade.qty }}</td>
                            <td>{{ item.trade.flprc }}</td>
                            <td>{{ formatTime(item.trade.fltm || item.trade.norentm) }}</td>
                            <td class="text-success">
                                {{ item.trade.stat === 'Ok' ? 'EXECUTED' : item.trade.stat }}
                            </td>
                            <td></td>
                        </tr>
                    </template>
                </template>
                <tr v-else>
                    <td colspan="8" class="text-center">
                        {{ props.pendingOnly ? 'No active orders' : 'No orders or trades' }}
                        on selected broker {{ selectedBroker.brokerName }}
                    </td>
                </tr>
            </tbody>
        </table>
    </div>

    <!-- Mobile view -->
    <div class="d-md-none mt-3">
        <div v-if="displayedItems.length" class="list-group">
            <div v-for="(item, index) in displayedItems" :key="`${item.norenordno}-${index}`" class="list-group-item bg-color">
                <template v-if="item.order && (item.order.status !== 'COMPLETE' || !item.trade)">
                    <h6 class="mb-2">Order</h6>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Side:</span>
                        <strong :class="transactionSideClass(item.order.trantype)">{{ formatTranType(item.order.trantype) }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Order No:</span>
                        <strong>{{ item.order.norenordno }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Symbol:</span>
                        <strong>{{ formatTradingSymbol(item.order.tsym) }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Quantity:</span>
                        <strong>{{ item.order.qty }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Price:</span>
                        <strong>{{ item.order.prc }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Time:</span>
                        <strong>{{ formatTime(item.order.norentm) }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Status:</span>
                        <strong :class="{
                            'text-danger': item.order.status === 'REJECTED',
                            'text-warning': isPendingOrder(item.order.status)
                        }">{{ item.order.status }}</strong>
                    </div>
                    <div v-if="item.order.rejreason" class="mb-2">
                        <span>Reason:</span>
                        <strong class="text-danger ms-2 text-end w-100">{{ item.order.rejreason }}</strong>
                    </div>
                    <PendingOrderEditor v-if="isPendingOrder(item.order.status)"
                        :order="item.order" :broker-name="selectedBroker.brokerName" />
                </template>
                <template v-if="item.trade && !props.pendingOnly">
                    <h6 class="mb-2">Trade</h6>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Side:</span>
                        <strong :class="transactionSideClass(item.trade.trantype)">{{ formatTranType(item.trade.trantype) }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Order No:</span>
                        <strong>{{ item.trade.norenordno }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Symbol:</span>
                        <strong>{{ formatTradingSymbol(item.trade.tsym) }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Quantity:</span>
                        <strong>{{ item.trade.flqty ?? item.trade.qty }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Price:</span>
                        <strong>{{ item.trade.flprc }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Time:</span>
                        <strong>{{ formatTime(item.trade.fltm || item.trade.norentm) }}</strong>
                    </div>
                    <div class="d-flex justify-content-between mb-2">
                        <span>Status:</span>
                        <strong class="text-success">{{ item.trade.stat === 'Ok' ? 'EXECUTED' : item.trade.stat
                            }}</strong>
                    </div>
                </template>
            </div>
        </div>
        <div v-else class="text-center p-3">
            {{ props.pendingOnly ? 'No active orders' : 'No orders or trades' }}
            on selected broker {{ selectedBroker.brokerName }}
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import PendingOrderEditor from './PendingOrderEditor.vue'
import type { BrokerAccount, BrokerOrder } from '@/types/domain'
import { formatTradingSymbol, formatTime } from '@/composables/useFormatters';

const props = withDefaults(defineProps<{
    combinedOrdersAndTrades: Array<{
        norenordno: string;
        order: BrokerOrder | null;
        trade: BrokerOrder | null;
    }>;
    selectedBroker: BrokerAccount;
    pendingOnly?: boolean;
}>(), {
    pendingOnly: false
});

const activeOrderStatuses = new Set([
    'OPEN', 'PENDING', 'PARTIAL', 'PARTIALLY_FILLED', 'TRIGGER_PENDING',
    'OPEN_PENDING', 'CANCEL_PENDING', 'MODIFY_PENDING', 'AMO_REQ_RECEIVED',
    'VALIDATION_PENDING'
]);
const normalizedOrderStatus = (status: string | undefined) =>
    String(status ?? '').toUpperCase().replace(/ /g, '_');
const isPendingOrder = (status: string | undefined) =>
    activeOrderStatuses.has(normalizedOrderStatus(status));
const displayedItems = computed(() => props.pendingOnly
    ? props.combinedOrdersAndTrades.filter(({ order }) => order && isPendingOrder(order.status))
    : props.combinedOrdersAndTrades);

// Format trantype
const formatTranType = (trantype) => {
    switch (trantype) {
        case 'S':
            return 'SELL';
        case 'B':
            return 'BUY';
        default:
            return trantype;
    }
};
const transactionSideClass = (trantype) =>
    trantype === 'B' ? 'text-success' : trantype === 'S' ? 'text-danger' : '';
</script>
