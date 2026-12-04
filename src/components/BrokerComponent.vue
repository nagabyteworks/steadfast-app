<template>
    <section class="row justify-content-between my-3">
        <!-- Broker Information -->
        <div class="col-12 col-md-4 col-lg-4 d-flex align-items-center justify-content-start">
            <select class="form-select form-select-sm me-2" v-model="selectedBroker">
                <option value="" disabled>Select broker</option>
                <option v-for="broker in availableBrokers" :key="broker.clientId" :value="broker.brokerName">
                    {{ broker.brokerName }} {{ maskBrokerClientId(broker.clientId) }}
                </option>
            </select>
            <span class="small text-nowrap" :class="brokerStatus === 'Connected' ? 'text-success' : 'text-danger'"
                :title="connectionLabel">{{ brokerStatus === 'Connected' ? 'Connected' : 'Not connected' }}</span>
        </div>

        <!-- Funds -->
        <div
            class="col-12 col-md-8 col-lg-8 d-flex align-items-center justify-content-md-around justify-content-between mt-2 mt-md-0">
            <span class="me-3">
                <small class="text-muted">Funds</small>
                <span class="ms-1 fw-bold">₹{{ availableBalance !== null ? availableBalance.toLocaleString('en-IN', {
                    maximumFractionDigits: 2
                }) : 'N/A' }}</span>
            </span>
            <span :title="usedAmountIsEstimated ? 'Estimate: cost of open long options only; short-position margin is not included' : 'Broker-reported margin used'">
                <small class="text-muted">{{ usedAmountIsEstimated ? 'Used (est.)' : 'Used' }}</small>
                <span class="ms-1 fw-bold">{{ usedAmount == null ? 'N/A' : '₹' + usedAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 }) }}</span>
            </span>
            <span class="ms-3" :title="projectedAvailableIsEstimated ? 'Estimate: Funds + net P&amp;L; actual broker balance can differ' : 'Broker-reported margin available'">
                <small class="text-muted">{{ projectedAvailableIsEstimated ? 'Available (est.)' : 'Available' }}</small>
                <span class="ms-1 fw-bold">{{ projectedAvailable == null ? 'N/A' : '₹' + projectedAvailable.toLocaleString('en-IN', { maximumFractionDigits: 2 }) }}</span>
            </span>
        </div>

    </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { updateSelectedBrokerOnServer } from '../api/broker';
import type { BrokerAccount } from '@/types/domain'
import { brokerConnectionColor } from '@/composables/useBrokerFunctions'

const props = withDefaults(defineProps<{
    selectedBrokerName?: string;
    availableBrokers: BrokerAccount[];
    brokerStatus?: string;
    availableBalance?: number | null;
    usedAmount?: number | null;
    usedAmountIsEstimated?: boolean;
    projectedAvailable?: number | null;
    projectedAvailableIsEstimated?: boolean;
}>(), {
  projectedAvailableIsEstimated: true
});

const emit = defineEmits<{
    'update:selectedBrokerName': [value: string];
}>();

const connectionLabel = computed(() => brokerConnectionColor.value === 'text-success'
    ? 'Broker connected; market data current'
    : brokerConnectionColor.value === 'text-warning' ? 'Broker connecting or market data stale'
    : 'Broker disconnected or unauthenticated');

const selectedBroker = computed({
    get: () => props.selectedBrokerName,
    set: async (value) => {
        emit('update:selectedBrokerName', value);
        if (value) {
            try {
                await updateSelectedBrokerOnServer(value.toLowerCase());
            } catch (error) {
                console.error('Failed to update broker on server:', error);
                // You might want to handle this error, perhaps by showing a notification to the user
            }
        }
    }
});

const maskBrokerClientId = (clientId?: string) => {
    if (!clientId) return 'N/A'
    const length = clientId.length
    if (length <= 2) return clientId
    const maskLength = Math.max(1, Math.floor(length / 2))
    const startUnmaskedLength = Math.ceil((length - maskLength) / 2)
    const endUnmaskedLength = length - startUnmaskedLength - maskLength
    const firstPart = clientId.slice(0, startUnmaskedLength)
    const lastPart = clientId.slice(-endUnmaskedLength)
    const middleMask = '*'.repeat(maskLength)
    return `${firstPart}${middleMask}${lastPart}`
}

const getBrokerClientId = (brokerName: string) => {
    let clientId = '';
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key.startsWith(`broker_${brokerName}_`)) {
            const brokerDetails = JSON.parse(localStorage.getItem(key));
            clientId = brokerDetails.clientId;
            break;
        }
    }
    return clientId ? `(${clientId})` : '';
}
</script>

<style scoped>
select { width: auto; max-width: 100%; }
</style>
