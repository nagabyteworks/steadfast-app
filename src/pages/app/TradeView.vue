<template>
  <AppNavigationComponent />
  <!-- Brokers, Broker Status, Total Funds, Utilized Margin & Today's Date -->
  <BrokerComponent v-model:selectedBrokerName="selectedBrokerName" :availableBrokers="availableBrokers"
    :brokerStatus="brokerStatus" :availableBalance="availableBalance" :usedAmount="usedAmount" :usedAmountIsEstimated="usedAmountIsEstimated"
    :projectedAvailable="projectedAvailable" :projectedAvailableIsEstimated="projectedAvailableIsEstimated" />

  <!-- Place Order Form -->
  <section class="row my-3">
    <form @submit.prevent>
      <div v-if="selectedBroker?.brokerName === 'Flattrade' && positionsStale && !staleDismissed"
        class="alert alert-danger alert-dismissible">
        <button type="button" class="btn-close" aria-label="Close" @click="staleDismissed = true"></button>
        Position data is stale or unavailable. Last successful refresh:
        {{ flattradePositionsLastUpdatedAt ? new Date(flattradePositionsLastUpdatedAt).toLocaleTimeString() : 'never' }}.
        Automatic synchronization will resume when broker data is available.
      </div>
      <fieldset>
        <div class="trade-controls">
          <!-- Master Symbol Selection -->
          <div>
            <label for="MasterSymbol" class="form-label mb-0 small">Master Symbol</label>
            <select id="MasterSymbol" class="form-select form-select-sm" aria-label="Master Symbol"
              v-model="selectedMasterSymbol">
              <option v-for="symbol in masterSymbolOptions" :key="symbol" :value="symbol">
                {{ symbol }}
              </option>
            </select>
          </div>

          <!-- Expiry Date Selection -->
          <div>
            <label for="Expiry" class="form-label mb-0 small">Expiry Date</label>
            <select id="Expiry" class="form-select form-select-sm" aria-label="Expiry" v-model="selectedExpiry"
             >
              <option v-for="date in expiryDates" :key="date" :value="date">
                {{ formatDate(date) }}
              </option>
            </select>
          </div>

          <!-- Product Type Selection -->
          <div>
            <label for="ProductType" class="form-label mb-0 small">Product Type</label>
            <select id="ProductType" class="form-select form-select-sm" v-model="selectedProductType"
              aria-label="ProductType">
              <option v-for="productType in productTypes" :key="productType" :value="getProductTypeValue(productType)">
                {{ productType }}
              </option>
            </select>
          </div>

          <!-- Quantity Selection -->
          <div>
            <label for="Quantity" class="form-label mb-0 small">
              {{ selectedLots }} Lot{{ selectedLots !== 1 ? 's' : '' }} / Quantity
            </label>
            <div class="input-group input-group-sm">
              <input type="number" id="Quantity" class="form-control form-control-sm" v-model.number="selectedLots"
                :min="1" :max="maxLots" @input="updateSelectedQuantity"
                @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'quantity' })"
                />
              <span class="input-group-text">{{ selectedQuantity }}</span>
            </div>
          </div>

          <!-- Order Type -->
          <div>
            <label for="OrderType" class="form-label mb-0 small">Order Type</label>
            <div class="input-group input-group-sm">
              <select id="OrderType" class="form-select form-select-sm" aria-label="OrderType"
                v-model="selectedOrderType"
                @change="handleOrderTypeChange">
                <option v-for="(displayType, index) in displayOrderTypes" :key="orderTypes[index]"
                  :value="orderTypes[index]">
                  {{ displayType }}
                </option>
              </select>
            </div>
          </div>

          <div class="protection-inputs">
              <div>
                <label for="stoplossValue" class="form-label mb-0 small">SL</label>
                <div class="input-group input-group-sm">
                  <input type="number" class="form-control form-control-sm" id="stoplossValue"
                    aria-label="Predefined Stoploss (points)" v-model="stoplossValue"
                    @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'stoploss' })" />
                </div>
              </div>
              <div>
                <label for="targetValue" class="form-label mb-0 small">T</label>
                <div class="input-group input-group-sm">
                  <input type="number" class="form-control form-control-sm" id="targetValue"
                    aria-label="Predefined Target (points)" v-model="targetValue"
                    @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'target' })" />
                </div>
              </div>
              <div>
                <label for="targetTrailValue" class="form-label mb-0 small">TT</label>
                <div class="input-group input-group-sm">
                  <input type="number" class="form-control form-control-sm" id="targetTrailValue"
                    aria-label="Target trailing points" v-model="targetTrailValue"
                    @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'targetTrail' })" />
                </div>
              </div>
          </div>
        </div>

        <!-- Trading Symbols & Strikes -->
        <div class="row strike-row align-items-center justify-content-between mt-3">
          <!-- Call Strike Selection -->
          <div class="col-6 col-md-4 col-lg-4">
            <!-- Call Strike Details -->
            <div class="row mt-2">
              <div class="col-12 strike-header">
                <span class="strike-symbol">
                  {{ formatTradingSymbol(selectedCallStrike.tradingSymbol, true) }}
                </span>
                <StrikeSelector label="Call" v-model="selectedCallStrike" :strikes="callStrikes"
                  @change="updateTradingSymbol"
                  @wheel="(e) => handleFormInputMouseScroll(e, { type: 'strike', strikeType: 'CALL' })" />
                <div class="text-muted" v-if="showStrikeDetails">Security ID: {{ selectedCallStrike.securityId }}</div>
              </div>
              <div class="col-12 mt-2 d-flex flex-column flex-md-row align-items-start align-items-md-center justify-content-between">
                <span>
                  <span>LTP: </span>
                  <span class="ms-md-2 fw-bold" :class="{
                    'text-success': parseFloat(String(latestCallLTP)) > parseFloat(callOpenPrice),
                    'text-danger': parseFloat(String(latestCallLTP)) < parseFloat(callOpenPrice)
                  }">{{ formatPrice(latestCallLTP) }}
                  </span>
                  <small v-if="callPercentChange !== null" class="d-block d-md-inline ms-md-1" :class="callPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(callPercentChange) }})</small>
                </span>

                <span class="ms-md-2 fw-bold text-secondary">
                  ₹{{ optionOrderValue(latestCallLTP) }}
                </span>
              </div>
            </div>



            <!-- Call OHLC Values -->
            <div class="d-flex w-100 justify-content-around flex-wrap" v-if="showOHLCValues">
              <span class="text-primary">O: {{ formatPrice(callOpenPrice) }}</span>
              <span class="text-success">H: {{ formatPrice(callHighPrice) }}</span>
              <span class="text-danger">L: {{ formatPrice(callLowPrice) }}</span>
              <span class="text-warning">C: {{ formatPrice(callClosePrice) }}</span>
            </div>
            <!-- LTP Range Bar for Call Strike -->
            <LtpRangeBarComponent v-if="showLTPRangeBar" :ltpRangeWidth="callLtpRangeWidth"
              :openMarkerPosition="callOpenMarkerPosition" :lowPrice="callLowPrice" :highPrice="callHighPrice" />
          </div>

          <!-- Live Underlying Price -->
          <div class="order-3 order-md-0 col-12 col-md-4 col-lg-4 text-center mt-3 mt-md-0">
            <p class="mb-0" v-if="selectedMasterSymbol === 'NIFTY'">
              Nifty 50:
              <b :class="{
                'text-success': parseFloat(niftyPrice) > parseFloat(masterOpenPrice),
                'text-danger': parseFloat(niftyPrice) < parseFloat(masterOpenPrice)
              }">{{ formatPrice(niftyPrice) }}</b>
              <small v-if="masterPercentChange !== null" class="ms-1" :class="masterPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(masterPercentChange) }})</small>
            </p>
            <p class="mb-0" v-if="selectedMasterSymbol === 'BANKNIFTY'">
              Bank Nifty:
              <b :class="{
                'text-success': parseFloat(bankNiftyPrice) > parseFloat(masterOpenPrice),
                'text-danger': parseFloat(bankNiftyPrice) < parseFloat(masterOpenPrice)
              }">{{ formatPrice(bankNiftyPrice) }}</b>
              <small v-if="masterPercentChange !== null" class="ms-1" :class="masterPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(masterPercentChange) }})</small>
            </p>
            <p class="mb-0" v-if="selectedMasterSymbol === 'FINNIFTY'">
              Fin Nifty:
              <b :class="{
                'text-success': parseFloat(finniftyPrice) > parseFloat(masterOpenPrice),
                'text-danger': parseFloat(finniftyPrice) < parseFloat(masterOpenPrice)
              }">{{ formatPrice(finniftyPrice) }}</b>
              <small v-if="masterPercentChange !== null" class="ms-1" :class="masterPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(masterPercentChange) }})</small>
            </p>
            <p class="mb-0" v-if="selectedMasterSymbol === 'MIDCPNIFTY'">
              Nifty Mid Select:
              <b :class="{
                'text-success': parseFloat(midcpniftyPrice) > parseFloat(masterOpenPrice),
                'text-danger': parseFloat(midcpniftyPrice) < parseFloat(masterOpenPrice)
              }">{{ formatPrice(midcpniftyPrice) }}</b>
              <small v-if="masterPercentChange !== null" class="ms-1" :class="masterPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(masterPercentChange) }})</small>
            </p>
            <p class="mb-0" v-if="selectedMasterSymbol === 'SENSEX'">
              Sensex:
              <b :class="{
                'text-success': parseFloat(sensexPrice) > parseFloat(masterOpenPrice),
                'text-danger': parseFloat(sensexPrice) < parseFloat(masterOpenPrice)
              }">{{ formatPrice(sensexPrice) }}</b>
              <small v-if="masterPercentChange !== null" class="ms-1" :class="masterPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(masterPercentChange) }})</small>
            </p>
            <p class="mb-0" v-if="selectedMasterSymbol === 'BANKEX'">
              Bankex:
              <b :class="{
                'text-success': parseFloat(bankexPrice) > parseFloat(masterOpenPrice),
                'text-danger': parseFloat(bankexPrice) < parseFloat(masterOpenPrice)
              }">{{ formatPrice(bankexPrice) }}</b>
              <small v-if="masterPercentChange !== null" class="ms-1" :class="masterPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(masterPercentChange) }})</small>
            </p>
            <!-- Master OHLC Values -->
            <div class="d-flex w-100 justify-content-around flex-wrap" v-if="showOHLCValues">
              <span class="text-primary">O: {{ formatPrice(masterOpenPrice) }}</span>
              <span class="text-success">H: {{ formatPrice(masterHighPrice) }}</span>
              <span class="text-danger">L: {{ formatPrice(masterLowPrice) }}</span>
              <span class="text-warning">C: {{ formatPrice(masterClosePrice) }}</span>
            </div>
            <!-- LTP Range Bar for Live Underlying Price -->
            <LtpRangeBarComponent v-if="showLTPRangeBar" :ltpRangeWidth="ltpRangeWidth"
              :openMarkerPosition="openMarkerPosition" :lowPrice="masterLowPrice" :highPrice="masterHighPrice" />
          </div>

          <!-- Put Strike Selection -->
          <div class="col-6 col-md-4 col-lg-4">
            <!-- Put Strike Details -->
            <div class="row mt-2">
              <div class="col-12 strike-header put-strike">
                <span class="strike-symbol">
                  {{ formatTradingSymbol(selectedPutStrike.tradingSymbol, true) }}
                </span>
                <StrikeSelector label="Put" v-model="selectedPutStrike" :strikes="putStrikes"
                  @change="updateTradingSymbol"
                  @wheel="(e) => handleFormInputMouseScroll(e, { type: 'strike', strikeType: 'PUT' })" />
                <div class="text-muted" v-if="showStrikeDetails">Security ID: {{ selectedPutStrike.securityId }}</div>
              </div>
              <div class="col-12 mt-2 d-flex flex-column-reverse flex-md-row align-items-start align-items-md-center justify-content-between">
                <span class="ms-md-2 fw-bold text-secondary">
                  ₹{{ optionOrderValue(latestPutLTP) }}
                </span>
                <span>
                  <span>LTP: </span>
                  <span class="ms-md-2 fw-bold" :class="{
                    'text-success': parseFloat(String(latestPutLTP)) > parseFloat(putOpenPrice),
                    'text-danger': parseFloat(String(latestPutLTP)) < parseFloat(putOpenPrice)
                  }">{{ formatPrice(latestPutLTP) }}
                  </span>
                  <small v-if="putPercentChange !== null" class="d-block d-md-inline ms-md-1" :class="putPercentChange >= 0 ? 'text-success' : 'text-danger'">({{ formatPercent(putPercentChange) }})</small>
                </span>
              </div>
            </div>

            <!-- Put OHLC Values -->
            <div class="d-flex w-100 justify-content-around flex-wrap" v-if="showOHLCValues">
              <span class="text-primary">O: {{ formatPrice(putOpenPrice) }}</span>
              <span class="text-success">H: {{ formatPrice(putHighPrice) }}</span>
              <span class="text-danger">L: {{ formatPrice(putLowPrice) }}</span>
              <span class="text-warning">C: {{ formatPrice(putClosePrice) }}</span>
            </div>
            <!-- LTP Range Bar for Put Strike -->
            <LtpRangeBarComponent v-if="showLTPRangeBar" :ltpRangeWidth="putLtpRangeWidth"
              :openMarkerPosition="putOpenMarkerPosition" :lowPrice="putLowPrice" :highPrice="putHighPrice" />
          </div>
        </div>

        <div class="row align-items-center justify-content-between mt-3">
          <!-- Call Strike Buy/Sell Buttons -->
          <div class="order-1 order-md-1 order-lg-1 col-6 col-md-4 col-lg-4">
            <div class="btn-group col-12 col-md-10 col-lg-10">
              <button type="button" class="btn btn-sm btn-success fs-6 my-2 w-75"
                @click="handleOrderClick('BUY', 'CALL')"
                :data-bs-toggle="selectedOrderType === orderTypes[1] ? 'modal' : null"
                :data-bs-target="selectedOrderType === orderTypes[1] ? '#PlaceLimitOrderWindow' : null">
                <kbd v-if="enableHotKeys">
                  <font-awesome-icon icon="arrow-up" />
                </kbd>
                Buy CE
              </button>
              <button type="button"
                class="btn btn-sm btn-outline-success fs-6 my-2 dropdown-toggle dropdown-toggle-split w-25"
                data-bs-toggle="dropdown" aria-expanded="false" data-bs-reference="parent" data-bs-offset="0,-7">
                <span class="visually-hidden">Toggle Dropdown</span>
              </button>
              <ul class="dropdown-menu">
                <li>
                  <a class="dropdown-item" @click="setOrderDetails('BUY', 'CALL')" data-bs-toggle="modal"
                    data-bs-target="#PlaceLimitOrderWithResetOrderTypeWindow">Place Limit Order</a>
                </li>
                <li>
                  <a class="dropdown-item" @click="stopOrder.open('BUY', 'CALL')" data-bs-toggle="modal"
                    data-bs-target="#PlaceStopLossOrderWindow">Place Stop Loss Order</a>
                </li>
              </ul>
            </div>
            <div class="btn-group col-12 col-md-10 col-lg-10">
              <button type="button" class="btn btn-sm btn-danger fs-6 w-75" @click="handleOrderClick('SELL', 'CALL')"
                :data-bs-toggle="selectedOrderType === orderTypes[1] ? 'modal' : null"
                :data-bs-target="selectedOrderType === orderTypes[1] ? '#PlaceLimitOrderWindow' : null">
                <kbd v-if="enableHotKeys">
                  <font-awesome-icon icon="arrow-left" />
                </kbd>
                Sell CE
              </button>
              <button type="button"
                class="btn btn-sm btn-outline-danger fs-6 dropdown-toggle dropdown-toggle-split w-25"
                data-bs-toggle="dropdown" aria-expanded="false" data-bs-reference="parent">
                <span class="visually-hidden">Toggle Dropdown</span>
              </button>
              <ul class="dropdown-menu">
                <li>
                  <a class="dropdown-item" @click="setOrderDetails('SELL', 'CALL')" data-bs-toggle="modal"
                    data-bs-target="#PlaceLimitOrderWithResetOrderTypeWindow">Place Limit Order</a>
                </li>
                <li>
                  <a class="dropdown-item" @click="stopOrder.open('SELL', 'CALL')" data-bs-toggle="modal"
                    data-bs-target="#PlaceStopLossOrderWindow">Place Stop Loss Order</a>
                </li>
              </ul>
            </div>
          </div>

          <!-- Close & Cancel Buttons -->
          <div class="order-3 order-md-2 order-lg-2 col-12 col-md-4 col-lg-4 text-center">
            <div class="d-flex justify-content-center gap-2">
              <button type="button" class="btn btn-sm btn-success text-nowrap" :disabled="bothOrdersBusy"
                @click="handleBothOrderClick('BUY')">
                Buy Both
              </button>
              <button type="button" class="btn btn-sm btn-danger text-nowrap" :disabled="bothOrdersBusy"
                @click="handleBothOrderClick('SELL')">
                Sell Both
              </button>
            </div>
            <div class="d-flex justify-content-center gap-2 mt-1">
              <button v-if="selectedShoonyaPositionsSet.size === 0 && selectedFlattradePositionsSet.size === 0"
                class="btn btn-sm btn-outline text-nowrap" @click="closeAllPositions">
                <kbd v-if="enableHotKeys">F6</kbd>
                Close All
              </button>
              <button v-else class="btn btn-sm btn-outline text-nowrap" @click="closeSelectedPositions">
                <kbd v-if="enableHotKeys">F6</kbd>
                Close Selected
              </button>
              <button class="btn btn-sm btn-outline text-nowrap" @click="cancelPendingOrders">
                <kbd v-if="enableHotKeys">F7</kbd>
                Cancel Orders
              </button>
            </div>
          </div>
          <!-- Put Strike Buy/Sell Buttons -->
          <div class="order-2 order-md-3 order-lg-3 col-6 col-md-4 col-lg-4 text-end">
            <div class="btn-group col-12 col-md-10 col-lg-10">
              <button type="button" class="btn btn-sm btn-success fs-6 my-2 w-75"
                @click="handleOrderClick('BUY', 'PUT')"
                :data-bs-toggle="selectedOrderType === orderTypes[1] ? 'modal' : null"
                :data-bs-target="selectedOrderType === orderTypes[1] ? '#PlaceLimitOrderWindow' : null">
                <kbd v-if="enableHotKeys">
                  <font-awesome-icon icon="arrow-down" />
                </kbd>
                Buy PE
              </button>
              <button type="button"
                class="btn btn-sm btn-outline-success fs-6 my-2 dropdown-toggle dropdown-toggle-split w-25"
                data-bs-toggle="dropdown" aria-expanded="false" data-bs-reference="parent" data-bs-offset="0,-7">
                <span class="visually-hidden">Toggle Dropdown</span>
              </button>
              <ul class="dropdown-menu">
                <li>
                  <a class="dropdown-item" @click="setOrderDetails('BUY', 'PUT')" data-bs-toggle="modal"
                    data-bs-target="#PlaceLimitOrderWithResetOrderTypeWindow">Place Limit Order</a>
                </li>
                <li>
                  <a class="dropdown-item" @click="stopOrder.open('BUY', 'PUT')" data-bs-toggle="modal"
                    data-bs-target="#PlaceStopLossOrderWindow">Place Stop Loss Order</a>
                </li>
              </ul>
            </div>
            <div class="btn-group col-12 col-md-10 col-lg-10">
              <button type="button" class="btn btn-sm btn-danger fs-6 w-75" @click="handleOrderClick('SELL', 'PUT')"
                :data-bs-toggle="selectedOrderType === orderTypes[1] ? 'modal' : null"
                :data-bs-target="selectedOrderType === orderTypes[1] ? '#PlaceLimitOrderWindow' : null">
                <kbd v-if="enableHotKeys">
                  <font-awesome-icon icon="arrow-right" />
                </kbd>
                Sell PE
              </button>
              <button type="button"
                class="btn btn-sm btn-outline-danger fs-6 dropdown-toggle dropdown-toggle-split w-25"
                data-bs-toggle="dropdown" aria-expanded="false" data-bs-reference="parent">
                <span class="visually-hidden">Toggle Dropdown</span>
              </button>
              <ul class="dropdown-menu">
                <li>
                  <a class="dropdown-item" @click="setOrderDetails('SELL', 'PUT')" data-bs-toggle="modal"
                    data-bs-target="#PlaceLimitOrderWithResetOrderTypeWindow">Place Limit Order</a>
                </li>
                <li>
                  <a class="dropdown-item" @click="stopOrder.open('SELL', 'PUT')" data-bs-toggle="modal"
                    data-bs-target="#PlaceStopLossOrderWindow">Place Stop Loss Order</a>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </fieldset>
    </form>
  </section>

  <div v-if="brokerMessage" class="broker-toast shadow rounded p-3" role="status" aria-live="polite">
    {{ brokerMessage }}
  </div>
  <PnlComponent :stickyMTM="stickyMTM" :totalCapitalPercentage="totalCapitalPercentage"
    :totalBuyValue="totalBuyValue" :totalSellValue="totalSellValue"
    :totalNetQty="totalNetQty" :totalTax="totalTax" :otherTradingCharges="otherTradingCharges"
    :riskReached="riskReached" :targetReached="targetReached" />

  <!-- Positions & Trades -->
  <section class="row pb-3">
    <div class="col-12">
      <div class="row my-2">
        <nav class="col-12 col-xl-4 order-2 order-xl-1">
          <ul class="nav nav-tabs flex-nowrap position-tabs" role="tablist">
            <li class="nav-item">
              <a href="#" role="tab" :aria-selected="activeTab === 'positions'" class="nav-link" :class="{ active: activeTab === 'positions' }"
                @click.prevent="setActiveTab('positions')">
                <font-awesome-icon icon="hard-drive" class="nav-icon text-success" />
                <span class="ms-2">Positions</span>
              </a>
            </li>
            <li class="nav-item">
              <a href="#" role="tab" :aria-selected="activeTab === 'trades'" class="nav-link" :class="{ active: activeTab === 'trades' }"
                @click.prevent="setActiveTab('trades')">
                <font-awesome-icon icon="up-down" class="nav-icon text-primary" />
                <span class="ms-2">Trades</span>
              </a>
            </li>
            <li class="nav-item">
              <a href="#" role="tab" :aria-selected="activeTab === 'pending'" class="nav-link" :class="{ active: activeTab === 'pending' }"
                @click.prevent="setActiveTab('pending')">
                <span class="ms-2">Pending Orders</span>
              </a>
            </li>
          </ul>
        </nav>
        <div class="row g-2 align-items-center col-12 col-xl-8 order-1 order-xl-2 my-3 my-xl-0 daily-values"
          aria-label="Daily trade values">
          <div class="col-4">
            <b>Gross P&amp;L:
              <span class="d-block d-md-inline" :class="totalProfit > 0 ? 'text-success' : totalProfit < 0 ? 'text-danger' : null">
                ₹ {{ formatPrice(totalProfit) }}
              </span>
            </b>
          </div>
          <div class="col-4">
            <b>Total Charges: <span class="d-block d-md-inline">₹ {{ formatPrice(totalTradingCharges) }}</span></b>
          </div>
          <div class="col-4">
            <b>Net P&amp;L:
              <span class="d-block d-md-inline" :class="netPnl > 0 ? 'text-success' : netPnl < 0 ? 'text-danger' : null">
                ₹ {{ formatPrice(netPnl) }}
              </span>
            </b>
          </div>
        </div>
      </div>

      <div class="tab-content" id="myTabContent">
        <div class="tab-pane fade show active" id="positions-tab-pane" role="tabpanel" aria-labelledby="positions-tab"
          tabindex="0">

          <div class="TabContent bg-color">
            <!-- Positions Content -->
            <div v-show="activeTab === 'positions'">
              <!-- Flattrade Positions -->
              <PositionsTableComponent v-if="activeFetchFunction === 'fetchFlattradePositions'"
                :positions="flatTradePositionBook" :selected-broker="selectedBroker"
                :selected-positions-set="selectedFlattradePositionsSet"
                @update:selected-positions-set="selectedFlattradePositionsSet = $event"
                @exit-position="closePositionLots"
                @place-stop-order="showPositionStopOrder"
                @edit-lot-stoploss="editLotStoploss" @edit-lot-target="editLotTarget" @exit-lot="exitSingleLot" />

              <!-- Shoonya Positions -->
              <PositionsTableComponent v-if="activeFetchFunction === 'fetchShoonyaPositions'"
                :positions="shoonyaPositionBook" :selected-broker="selectedBroker"
                :selected-positions-set="selectedShoonyaPositionsSet"
                @update:selected-positions-set="selectedShoonyaPositionsSet = $event"
                @exit-position="closePositionLots"
                @place-stop-order="showPositionStopOrder"
                @edit-lot-stoploss="editLotStoploss" @edit-lot-target="editLotTarget" @exit-lot="exitSingleLot" />

            </div>

            <!-- Trades Content -->
            <div v-show="activeTab === 'trades' || activeTab === 'pending'">
              <OrdersNTradesComponent
                v-if="activeFetchFunction === 'fetchFlattradeOrdersTradesBook' || activeFetchFunction === 'fetchShoonyaOrdersTradesBook'"
                :combinedOrdersAndTrades="combinedOrdersAndTrades" :selectedBroker="selectedBroker"
                :pending-only="activeTab === 'pending'" />

              <p class="text-secondary my-2">
                {{ activeTab === 'pending'
                  ? 'Only open or still-pending orders from the selected broker are shown.'
                  : 'This trades tab combines orders and executed trades from the selected broker.' }}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Limit Price Input Modal (conditionally rendered) -->
  <div class="modal fade" id="PlaceLimitOrderWindow" tabindex="-1" aria-labelledby="PlaceLimitOrderWindowLabel"
    aria-hidden="true" @hidden.bs.modal="advanceBothOrderSequence">
    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header order-dialog-header" :class="limitDialogHeaderClass">
          <h1 class="modal-title fs-6" id="PlaceLimitOrderWindowLabel">
            {{ modalTransactionType }} {{ modalOptionType }}: {{ selectedMasterSymbol }} {{
              selectedStrike.strikePrice }} {{ selectedStrike.expiryDate }}
          </h1>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
        </div>
        <form @submit.prevent>
          <div class="modal-body">
            <div class="col-12">
              <label for="LimitPrice" class="form-label mb-0">Limit Price</label>
              <input type="number" id="LimitPrice" class="form-control" v-model="limitPrice"
                placeholder="Enter limit price" :class="{ 'is-invalid': !isValidLimitPrice }" min="1" step="1" />
              <div class="invalid-feedback" v-if="!isValidLimitPrice">
                {{ limitPriceErrorMessage }}
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-sm fs-6 btn-secondary" data-bs-dismiss="modal">
              Cancel
            </button>
            <button type="button" class="btn btn-sm fs-6" :class="limitDialogActionClass" :disabled="!isValidLimitPrice"
              data-bs-dismiss="modal" @click="submitLimitOrder">
              Place Order
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>

  <!-- Limit Price Input Modal with Reset Order Type (conditionally rendered) -->
  <div class="modal fade" id="PlaceLimitOrderWithResetOrderTypeWindow" tabindex="-1"
    aria-labelledby="PlaceLimitOrderWithResetOrderTypeWindowLabel" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header order-dialog-header" :class="limitDialogHeaderClass">
          <h1 class="modal-title fs-6" id="PlaceLimitOrderWithResetOrderTypeWindowLabel">
            {{ modalTransactionType }} {{ modalOptionType }}: {{ selectedMasterSymbol }} {{
              selectedStrike.strikePrice }} {{ selectedStrike.expiryDate }}
          </h1>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"
            @click="resetOrderTypeIfNeeded"></button>
        </div>
        <form @submit.prevent>
          <div class="modal-body">
            <div class="col-12">
              <label for="LimitPrice" class="form-label mb-0">Limit Price</label>
              <input type="number" id="LimitPrice" class="form-control" v-model="limitPrice"
                placeholder="Enter limit price" :class="{ 'is-invalid': !isValidLimitPrice }" min="1" step="1" />
              <div class="invalid-feedback" v-if="!isValidLimitPrice">
                {{ limitPriceErrorMessage }}
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-sm fs-6 btn-secondary" data-bs-dismiss="modal"
              @click="resetOrderTypeIfNeeded">
              Cancel
            </button>
            <button type="button" class="btn btn-sm fs-6" :class="limitDialogActionClass" :disabled="!isValidLimitPrice"
              data-bs-dismiss="modal" @click="validateAndPlaceOrder">
              Place Order
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>

  <div class="modal fade" id="PlaceStopLossOrderWindow" tabindex="-1"
    aria-labelledby="PlaceStopLossOrderWindowLabel" aria-hidden="true"
    data-bs-backdrop="static" data-bs-keyboard="false">
    <div class="modal-dialog modal-dialog-centered stop-order-dialog">
      <div class="modal-content">
        <div class="modal-header p-2 order-dialog-header" :class="stopDialogHeaderClass">
          <h1 class="modal-title fs-6" id="PlaceStopLossOrderWindowLabel">
            {{ stopDialogSide }} SL: {{ stopOrder.symbolLabel }}
          </h1>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"
            :disabled="stopOrder.busy"></button>
        </div>
        <form @submit.prevent="submitStopLossOrder">
          <div class="modal-body p-2">
            <div class="stop-price-row mb-2">
              <div>
                <label for="StopLossTriggerPrice" class="form-label small mb-0">SL Trigger Price</label>
                <input type="number" id="StopLossTriggerPrice" class="form-control form-control-sm" v-model="stopOrder.triggerPrice"
                  min="0.05" step="0.05" :disabled="stopOrder.busy" />
              </div>
              <div>
                <label for="StopLossLimitPrice" class="form-label small mb-0">SL Limit Price</label>
                <div class="input-group input-group-sm">
                  <input type="number" id="StopLossLimitPrice" class="form-control form-control-sm" v-model="stopOrder.limitPrice"
                    min="0.05" step="0.05" :disabled="stopOrder.busy || !stopOrder.limitEditing" />
                  <button type="button" class="btn btn-outline-secondary" aria-label="Edit SL limit price"
                    :disabled="stopOrder.busy" @click="stopOrder.limitEditing = !stopOrder.limitEditing">✎</button>
                </div>
              </div>
            </div>
            <div class="stop-quantity-row">
              <div>
                <label for="StopLossLots" class="form-label small mb-0">Lots / Quantity</label>
                <div class="input-group input-group-sm">
                  <input type="number" id="StopLossLots" class="form-control" v-model="stopOrder.lots"
                    min="1" step="1" :disabled="stopOrder.busy" />
                  <span class="input-group-text">{{ Number.isFinite(stopOrder.quantity) ? stopOrder.quantity : '-' }}</span>
                </div>
              </div>
              <div class="stop-ltp text-end">
                <span class="form-label small mb-0 d-block">Live LTP</span>
                <strong v-if="stopOrder.ltp != null">{{ formatPrice(stopOrder.ltp) }}</strong>
                <strong v-else>-</strong>
              </div>
            </div>
            <div v-if="stopOrder.error || stopOrder.priceError || stopOrder.lotsError" class="text-danger small mt-2" role="alert">
              {{ stopOrder.error || stopOrder.priceError || stopOrder.lotsError }}
            </div>
          </div>
          <div class="modal-footer p-2">
            <button type="button" class="btn btn-sm fs-6 btn-secondary" data-bs-dismiss="modal"
              :disabled="stopOrder.busy">Cancel</button>
            <button type="submit" class="btn btn-sm fs-6" :class="stopDialogActionClass" :disabled="!stopOrder.valid">
              {{ stopOrder.busy ? 'Submitting…' : 'Place Order' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Modal } from 'bootstrap';
import { usesServerManagedAccount } from '@/config/profile';
import { computed, reactive, ref, onMounted, onBeforeUnmount, watch } from 'vue';
import AppNavigationComponent from '@/components/AppNavigationComponent.vue';
import StrikeSelector from '@/components/StrikeSelector.vue';
import BrokerComponent from '@/components/BrokerComponent.vue';
import { checkAllTokens } from '@/composables/useBrokerTokenValidator';
import { updateSelectedBrokerOnServer } from '@/api/broker';
import { fetchFundLimit, updateOrdersAndPositions } from '@/composables/usePositionManagement';
import PositionsTableComponent from '@/components/PositionsTableComponent.vue';
import OrdersNTradesComponent from '@/components/OrdersNTradesComponent.vue';
import LtpRangeBarComponent from '@/components/LtpRangeBarComponent.vue';
import PnlComponent from '@/components/PnlComponent.vue';

// Global State
import {
  selectedCallStrike, selectedPutStrike, selectedMasterSymbol, shoonyaPositionBook, flatTradePositionBook, selectedBroker, selectedBrokerName, selectedExchange, selectedProductType,
  toastMessage, showToast,
  accountRefreshing, accountRefreshedAt, accountRefreshHandler, selectedQuantity, stoplossValue, targetValue, targetTrailValue, selectedOrderType, limitPrice, selectedFlattradePositionsSet, selectedShoonyaPositionsSet, enableHotKeys, exchangeSymbols, selectedExpiry, selectedStrike, callStrikes, putStrikes, allSymbolsData,
  currentTime,
  showLTPRangeBar,
  showOHLCValues,
  showStrikeDetails,
  stickyMTM,
  activeTab,
  expiryDates,
  niftyPrice,
  bankNiftyPrice,
  finniftyPrice,
  midcpniftyPrice,
  sensexPrice,
  bankexPrice,
  modalTransactionType,
  modalOptionType,
  latestCallLTP,
  latestPutLTP,
  callPercentChange,
  putPercentChange,
  activeFetchFunction,
  masterOpenPrice,
  masterHighPrice,
  masterLowPrice,
  masterClosePrice,
  callOpenPrice,
  callHighPrice,
  callLowPrice,
  callClosePrice,
  putOpenPrice,
  putHighPrice,
  putLowPrice,
  putClosePrice,
  productionAccountError, flattradePositionsStale,
  flattradePositionsLastUpdatedAt,
  masterPercentChange, brokerMessage, systemNotices, riskRules, reconciliationRequired, riskSyncAvailable,
  reconciliationStatus,
} from '@/stores/globalStore'


// Broker Selection Composables
import { availableBrokers, brokerStatus } from '@/composables/useBrokerFunctions'

// Trade Configuration Composables
import { productTypes, getProductTypeValue, updateAvailableQuantities, orderTypes, displayOrderTypes, selectedLots, loadLots, updateSelectedQuantity, updateStrikesForExpiry } from '@/composables/useTradeConfiguration'

// Order Management Composables
import { closeAllPositions, cancelPendingOrders, closeSelectedPositions, closePositionLots } from '@/composables/useOrderManagement'
import { syncLotLedger, saveLotProtection, exitSingleLot } from '@/composables/useLotPositions'
import { createPairOrderFlow } from '@/composables/usePairOrderFlow'
import { isAutoRefreshWindow } from '@/composables/useRefreshWindow'
import { useStopLossOrder } from '@/composables/useStopLossOrder'

// Risk Management Composables
import { getPositionRiskStatus, syncRiskRules } from '@/composables/useRiskManagement'

// Keyboard Shortcuts Composables
import { handleHotKeys } from '@/composables/useKeyboardShortcuts'

// Market Data Composables
import { fetchTradingData, updateSymbolData } from '@/composables/useMarketData'

// Formatters
import {
  formatTradingSymbol,
  formatDate,
  formatPrice
} from '@/composables/useFormatters'

// WebSocket Composables
import { connectWebSocket, disconnectWebSocket } from '@/composables/useWebSocket'

// App Settings Composables
import { setDefaultExpiry, riskReached, targetReached, toggleLTPRangeBar } from '@/composables/useAppSettings'

import {
  // Methods
  setActiveTab,
  updateExchangeSymbols,
  setDefaultExchangeAndMasterSymbol,
  setActiveFetchFunctionAndFetch,
  validateAndPlaceOrder,
  handleOrderTypeChange,
  handleOrderClick,
  setOrderDetails,
  updateTradingSymbol,
  resetOrderTypeIfNeeded,

  // Computed properties
  exchangeOptions,
  masterSymbolOptions,
  maxLots,
  combinedOrdersAndTrades,
  isValidLimitPrice,
  limitPriceErrorMessage,
  ltpRangeWidth,
  callLtpRangeWidth,
  callOpenMarkerPosition,
  openMarkerPosition,
  putLtpRangeWidth,
  putOpenMarkerPosition,
  handleFormInputMouseScroll,
  showToastNotification
} from '@/composables/useTradeView'

// PnL Calculations Composables
import {
  netPnl, availableBalance, totalProfit, usedAmount, usedAmountIsEstimated, projectedAvailable, projectedAvailableIsEstimated,
  totalNetQty,
  totalBuyValue,
  totalSellValue,
  totalCapitalPercentage,
  totalTax,
  otherTradingCharges,
  totalTradingCharges,
} from '@/composables/usePnlCalculations'

const isServerManaged = usesServerManagedAccount;
const staleDismissed = ref(false);
const bothOrdersBusy = ref(false);
const stopOrder = reactive(useStopLossOrder())
const limitDialogHeaderClass = computed(() =>
  String(modalTransactionType.value).toUpperCase() === 'SELL' ? 'order-dialog-sell' : 'order-dialog-buy')
const limitDialogActionClass = computed(() =>
  String(modalTransactionType.value).toUpperCase() === 'SELL' ? 'btn-orange' : 'btn-blue')
const stopDialogSide = computed(() =>
  stopOrder.entrySide === 'BUY' ? 'SELL' : 'BUY')
const stopDialogHeaderClass = computed(() =>
  stopDialogSide.value === 'SELL' ? 'order-dialog-sell' : 'order-dialog-buy')
const stopDialogActionClass = computed(() =>
  stopDialogSide.value === 'SELL' ? 'btn-orange' : 'btn-blue')
const optionOrderValue = (ltp: string | number) => {
  const price = Number(ltp)
  const value = price * selectedQuantity.value
  return Number.isFinite(value) && price > 0 ? formatPrice(value) : '-'
}
const showPositionStopOrder = (position, quantity?: number, groupId?: string) => {
  stopOrder.openPosition(position, quantity, groupId)
  const element = document.getElementById('PlaceStopLossOrderWindow')
  if (element) Modal.getOrCreateInstance(element).show()
}
const submitStopLossOrder = async () => {
  if (await stopOrder.submit()) {
    const element = document.getElementById('PlaceStopLossOrderWindow')
    if (element) Modal.getOrCreateInstance(element).hide()
  }
}
const formatPercent = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
const positionsStale = computed(
  () => flattradePositionsStale.value ||
    !flattradePositionsLastUpdatedAt.value ||
    currentTime.value - flattradePositionsLastUpdatedAt.value > 120_000
)
const showBothOrderLimitModal = () => {
  const modalElement = document.getElementById('PlaceLimitOrderWindow')
  if (!modalElement) throw new Error('The limit-order dialog is unavailable')
  Modal.getOrCreateInstance(modalElement).show()
}
const pairOrderFlow = createPairOrderFlow({
  legs: ['CALL', 'PUT'],
  prepareLeg: (transactionType, optionType) => {
    modalTransactionType.value = transactionType
    modalOptionType.value = optionType
    selectedStrike.value = optionType === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value
    handleOrderTypeChange()
  },
  openDialog: showBothOrderLimitModal,
  setBusy: (busy) => { bothOrdersBusy.value = busy },
  onCanceled: (completedLegs) => {
    if (completedLegs > 0) showToastNotification('The remaining pair order was canceled.')
  }
})
const handleBothOrderClick = async (transactionType) => {
  const strikes = [selectedCallStrike.value, selectedPutStrike.value]
  if (strikes.some((strike) => !strike?.tradingSymbol || !strike?.securityId)) {
    showToastNotification('Select both CE and PE strikes before placing both orders.')
    return
  }
  if (bothOrdersBusy.value) return
  bothOrdersBusy.value = true
  if (selectedOrderType.value === 'LMT') {
    pairOrderFlow.start(transactionType)
    return
  }
  try {
    await handleOrderClick(transactionType, 'CALL')
    await handleOrderClick(transactionType, 'PUT')
  } finally {
    bothOrdersBusy.value = false
  }
}
const submitLimitOrder = async () => {
  await pairOrderFlow.submit(validateAndPlaceOrder)
}
const advanceBothOrderSequence = async () => {
  await pairOrderFlow.dialogHidden()
}
const riskNotices = computed(() => {
  const openSymbols = new Set(
    [...flatTradePositionBook.value, ...shoonyaPositionBook.value]
      .filter((position) => Number(position.netqty ?? position.netQty) !== 0)
      .map((position) => position.tsym)
  )
  if (!isServerManaged) return []
  const scheduler = reconciliationStatus.value
  const statusFresh = scheduler?.currentStatus === 'success' &&
    Date.now() - Number(scheduler.lastSuccessfulAt) <= 9000
  const statuses = statusFresh ? (scheduler.positions ?? {}) : {}
  const active = [...openSymbols].map((tsym) => {
    const recovery = reconciliationRequired.value[tsym]
    const status = getPositionRiskStatus({
      tsym,
      recovery,
      scheduler,
      riskSyncAvailable: riskSyncAvailable.value
    })
    return `${tsym}: ${status}`
  })
  const recentlyClosed = Object.entries(riskRules.value)
    .filter(([tsym, rule]) => !openSymbols.has(tsym) &&
      (statuses[tsym] === 'CLOSED' || rule.status === 'closed') &&
      Date.now() - Number(rule.updatedAt) < 5 * 60 * 1000)
    .map(([tsym]) => `${tsym}: CLOSED`)
  return [...active, ...recentlyClosed]
})
watch(riskNotices, (notices) => {
  systemNotices.value = notices
}, { immediate: true })
let timer;
let brokerSelectionReady = false;

watch([selectedBroker, brokerStatus], () => {
  if (!brokerSelectionReady) return;
  if (selectedBroker.value?.brokerName && brokerStatus.value === 'Connected') {
    connectWebSocket();
  } else {
    disconnectWebSocket();
  }
});

let accountRefreshInterval;

const editLotStoploss = (lot, price) =>
  void saveLotProtection(lot.lotId, { stopLoss: price == null ? null : Number(price) })
const editLotTarget = (lot, price) =>
  void saveLotProtection(lot.lotId, { target: price == null ? null : Number(price) })
// Re-validates the Flattrade session and reloads funds, orders and positions.
const refreshAccount = async () => {
  if (accountRefreshing.value) return;
  accountRefreshing.value = true;
  try {
    await checkAllTokens();
    if (selectedBroker.value?.brokerName) {
      await Promise.all([fetchFundLimit(), updateOrdersAndPositions(), syncRiskRules()]);
      await syncLotLedger()
    }
    accountRefreshedAt.value = Date.now();
  } catch (error) {
    console.error('Unable to refresh the account:', error.message);
  } finally {
    accountRefreshing.value = false;
  }
};

// Lifecycle hooks
onMounted(async () => {

  await checkAllTokens();
  await syncLotLedger();

  const storedBroker = localStorage.getItem('selectedBroker');
  if (storedBroker) {
    const brokerDetails = JSON.parse(storedBroker);
    const availableBroker = isServerManaged
      ? availableBrokers.value.find((broker) =>
        broker.brokerName === brokerDetails.brokerName && broker.clientId === brokerDetails.clientId)
      : brokerDetails;
    if (availableBroker) {
      selectedBroker.value = availableBroker;
      selectedBrokerName.value = availableBroker.brokerName;
      if (isServerManaged && brokerStatus.value === 'Connected') {
        try {
          await updateSelectedBrokerOnServer(availableBroker.brokerName.toLowerCase());
        } catch (error) {
          productionAccountError.value = 'Unable to start the broker stream. Check the service and reload.'
          console.error('Unable to start the broker stream:', error.message);
        }
      }
    } else {
      selectedBroker.value = null;
      selectedBrokerName.value = '';
      localStorage.removeItem('selectedBroker');
    }
  }
  brokerSelectionReady = true;

  // Load cached trading data
  const cachedData = JSON.parse(localStorage.getItem('cachedTradingData'));
  if (cachedData) {
    Object.keys(cachedData).forEach(key => {
      allSymbolsData[key] = cachedData[key];
    });
    updateExchangeSymbols();
    setDefaultExchangeAndMasterSymbol();
    updateSymbolData(selectedMasterSymbol.value);
    if (isServerManaged) {
      await fetchTradingData();
    }
  } else {
    updateExchangeSymbols();
    setDefaultExchangeAndMasterSymbol();
    await fetchTradingData();
  }

  updateAvailableQuantities();
  loadLots();
  updateSelectedQuantity();
  setDefaultExpiry();

  window.addEventListener('keydown', handleHotKeys);

  // Initialize with the default active tab
  await setActiveFetchFunctionAndFetch();

  timer = setInterval(() => {
    currentTime.value = Date.now();
  }, 1000);

  if (selectedBroker.value?.brokerName && brokerStatus.value === 'Connected') {
    connectWebSocket()
  }

  const ltpBarsavedPreference = localStorage.getItem('showLTPRangeBar');
  if (ltpBarsavedPreference !== null && JSON.parse(ltpBarsavedPreference) !== showLTPRangeBar.value) {
    toggleLTPRangeBar();
  }
  const ohlcValuesSavedPreference = localStorage.getItem('showOHLCValues');
  if (ohlcValuesSavedPreference !== null) {
    showOHLCValues.value = JSON.parse(ohlcValuesSavedPreference);
  }
  if (selectedExpiry.value) {
    updateStrikesForExpiry(selectedExpiry.value, true);
  }
  await syncRiskRules();
  accountRefreshInterval = setInterval(() => {
    if (isAutoRefreshWindow()) void refreshAccount();
  }, 3000);
  accountRefreshHandler.value = refreshAccount;
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleHotKeys);

  disconnectWebSocket();

  clearInterval(timer);
  clearInterval(accountRefreshInterval);
  accountRefreshHandler.value = null;
  systemNotices.value = [];
});


</script>

<style scoped>
.order-dialog-header.order-dialog-buy {
  background: #387ed1;
  color: #fff;
  border-bottom: 0;
}
.order-dialog-header.order-dialog-sell {
  background: #ff5722;
  color: #fff;
  border-bottom: 0;
}
.order-dialog-header .btn-close {
  filter: invert(1) grayscale(1) brightness(2);
}
.btn-blue {
  background: #387ed1;
  border-color: #387ed1;
  color: #fff;
}
.btn-orange {
  background: #ff5722;
  border-color: #ff5722;
  color: #fff;
}
.stop-order-dialog { max-width: 30rem; }
.stop-price-row,
.stop-quantity-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: .75rem;
  align-items: end;
}
.stop-ltp {
  min-width: 0;
  padding: .35rem .25rem;
}
.broker-toast {
  position: fixed;
  top: 1rem;
  right: 1rem;
  z-index: 1100;
  max-width: min(24rem, 90vw);
  background: var(--bs-body-bg);
  color: var(--bs-body-color);
  border: 1px solid var(--bs-border-color);
}
.trade-controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  align-items: end;
  gap: 16px;
}

.trade-controls > div {
  min-width: 0;
}

.trade-controls > div:not(.protection-inputs) :is(input, select) {
  padding-inline: 16px;
}

.protection-inputs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  grid-column: span 2;
}

.protection-inputs input {
  border-radius: 0;
  min-width: 0;
}

.protection-inputs > div + div input {
  border-left: 0;
}

.strike-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
  min-width: 0;
}
.strike-symbol { min-width: 0; overflow-wrap: anywhere; }

@media (max-width: 767.98px) {
  .strike-row { align-items: flex-start !important; }
  .strike-header { flex-direction: column; align-items: flex-start; }
  .strike-symbol { min-height: 3em; }
  .position-tabs .nav-item { flex: 1 1 0; min-width: 0; }
  .position-tabs .nav-link { padding: .5rem .2rem; text-align: center; white-space: nowrap; font-size: .75rem; }
  .position-tabs .nav-link span { margin-left: .25rem !important; }
  .daily-values { font-size: .75rem; }
  .daily-values > div { overflow-wrap: anywhere; }
}

@media (min-width: 768px) {
  .put-strike .strike-symbol { order: 1; text-align: right; }
}

@media (min-width: 992px) {
  .trade-controls {
    grid-template-columns: minmax(130px, 1.2fr) minmax(145px, 1.3fr)
      minmax(100px, 0.9fr) minmax(110px, 1fr) minmax(115px, 1fr) minmax(180px, 1.5fr);
  }
  .protection-inputs {
    grid-column: auto;
  }
}
</style>
