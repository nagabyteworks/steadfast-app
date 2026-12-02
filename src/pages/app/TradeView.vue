<template>
  <AppNavigationComponent />
  <!-- Brokers, Broker Status, Total Funds, Utilized Margin & Today's Date -->
  <BrokerComponent v-model:selectedBrokerName="selectedBrokerName" :availableBrokers="availableBrokers"
    :brokerStatus="brokerStatus" :availableBalance="availableBalance" :usedAmount="usedAmount"
    :todayExpirySymbol="todayExpirySymbol" />

  <!-- Place Order Form -->
  <section class="row mt-2">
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

              <div>
                <label for="stoplossValue" class="form-label mb-0 small">SL</label>
                <div class="input-group input-group-sm">
                  <input type="number" class="form-control form-control-sm" id="stoplossValue"
                    aria-label="Predefined Stoploss (points)" v-model="stoplossValue"
                    @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'stoploss' })" />
                  <span class="input-group-text">pt</span>
                </div>
              </div>
              <div>
                <label for="targetValue" class="form-label mb-0 small">T</label>
                <div class="input-group input-group-sm">
                  <input type="number" class="form-control form-control-sm" id="targetValue"
                    aria-label="Predefined Target (points)" v-model="targetValue"
                    @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'target' })" />
                  <span class="input-group-text">pt</span>
                </div>
              </div>
              <div>
                <label for="targetTrailValue" class="form-label mb-0 small">TT</label>
                <div class="input-group input-group-sm">
                  <input type="number" class="form-control form-control-sm" id="targetTrailValue"
                    aria-label="Target trailing points" v-model="targetTrailValue"
                    @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'targetTrail' })" />
                  <span class="input-group-text">pt</span>
                </div>
              </div>
          <!-- 1 Click Keys -->
          <div class="d-none d-md-block">
            <label for="enableHotKeys" class="form-label mb-0 small">1 Click Keys</label>
            <div class="form-check form-switch">
              <input class="form-check-input" type="checkbox" id="enableHotKeys" v-model="enableHotKeys"
                />
              <label class="form-check-label" for="enableHotKeys">
                {{ enableHotKeys ? 'Enabled' : 'Disabled' }}
              </label>
            </div>
          </div>
        </div>

        <!-- Trading Symbols & Strikes -->
        <div class="row align-items-center justify-content-between">
          <!-- Call Strike Selection -->
          <div class="col-6 col-md-4 col-lg-4">
            <!-- Call Strike Details -->
            <div class="row mt-2">
              <div class="col-12 d-flex align-items-center justify-content-between">
                <span class="text-wrap">
                  {{ formatTradingSymbol(selectedCallStrike.tradingSymbol, true) }}
                </span>
                <select id="CallStrike" class="form-select form-select-sm d-inline-block w-auto ms-2"
                  aria-label="Call Strike" v-model="selectedCallStrike"
                  @change="updateTradingSymbol(selectedCallStrike)"
                  @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'strike', strikeType: 'CALL' })">
                  <option v-for="strike in callStrikes" :key="strike.securityId" :value="strike">
                    {{ strike.strikePrice }}
                  </option>
                </select>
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
            <div class="small mt-2 broker-message text-break" role="status" aria-live="polite"
              v-if="spotNotificationMessages.length">
              <div v-for="message in spotNotificationMessages" :key="message" class="mb-1">{{ message }}</div>
            </div>
          </div>

          <!-- Put Strike Selection -->
          <div class="col-6 col-md-4 col-lg-4">
            <!-- Put Strike Details -->
            <div class="row mt-2">
              <div class="col-12 d-flex align-items-center justify-content-between">
                <select id="PutStrike" class="form-select form-select-sm d-inline-block w-auto me-2"
                  aria-label="Put Strike" v-model="selectedPutStrike"
                  @change="updateTradingSymbol(selectedPutStrike)"
                  @wheel.prevent="(e) => handleFormInputMouseScroll(e, { type: 'strike', strikeType: 'PUT' })">
                  <option v-for="strike in putStrikes" :key="strike.securityId" :value="strike">
                    {{ strike.strikePrice }}
                  </option>
                </select>
                <span class="text-wrap">
                  {{ formatTradingSymbol(selectedPutStrike.tradingSymbol, true) }}
                </span>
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

  <!-- Total Profit & Net PNL -->
  <PnlComponent :stickyMTM="stickyMTM" :totalCapitalPercentage="totalCapitalPercentage" :totalProfit="totalProfit"
    :totalNetQty="totalNetQty" :totalTax="totalTax" :otherTradingCharges="otherTradingCharges"
    :totalTradingCharges="totalTradingCharges"
    :riskReached="riskReached" :targetReached="targetReached" />

  <!-- Positions & Trades -->
  <section class="row pb-3">
    <div class="col-12">
      <div class="row my-2">
        <nav class="col-12 col-xl-4 order-2 order-xl-1">
          <ul class="navbar-nav d-flex flex-row">
            <li class="nav-item">
              <a href="#" class="nav-link" :class="{ 'active-route': activeTab === 'positions' }"
                @click.prevent="setActiveTab('positions')">
                <font-awesome-icon icon="hard-drive" class="nav-icon text-success" />
                <span class="ms-2">Positions</span>
              </a>
            </li>
            <li class="nav-item">
              <a href="#" class="nav-link" :class="{ 'active-route': activeTab === 'trades' }"
                @click.prevent="setActiveTab('trades')">
                <font-awesome-icon icon="up-down" class="nav-icon text-primary" />
                <span class="ms-2">Trades</span>
              </a>
            </li>
            <li class="nav-item">
              <a href="#" class="nav-link" :class="{ 'active-route': activeTab === 'pending' }"
                @click.prevent="setActiveTab('pending')">
                <span class="ms-2">Pending Orders</span>
              </a>
            </li>
          </ul>
        </nav>
        <div class="row g-2 align-items-center col-12 col-xl-8 order-1 order-xl-2 my-3 my-xl-0"
          aria-label="Daily trade values">
          <div class="col-12 col-md-4 text-nowrap">
            <b>Total Buy Value: <span class="text-success">₹ {{ formatPrice(totalBuyValue) }}</span></b>
          </div>
          <div class="col-12 col-md-4 text-nowrap">
            <b>Total Sell Value: <span class="text-danger">₹ {{ formatPrice(totalSellValue) }}</span></b>
          </div>
          <div class="col-12 col-md-4 text-nowrap">
            <b>Net P&amp;L:
              <span :class="netPnl > 0 ? 'text-success' : netPnl < 0 ? 'text-danger' : null">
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

              <p class="text-warning my-2" role="alert">
                SL-LMT and server target trailing are mandatory. Each entry order is shown as a lot group; SL-LMT
                protects the full group and the virtual target is monitored on the server. Check confirmed order IDs;
                displayed levels do not confirm broker protection, and triggered limits may remain unfilled.
                Close All and the position Exit button submit fresh market-like exits without cancelling pending orders.
                Cancel remaining orders manually: they can fill after the exit and reopen or reverse your position.
                Monitoring or exits can fail if the monitor, market-data feed, network or broker is unavailable.
                Broker order status is synchronized automatically; ACTION REQUIRED appears if recovery cannot safely confirm the state.
              </p>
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
        <div class="modal-header">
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
            <button type="button" class="btn btn-sm fs-6 btn-primary" :disabled="!isValidLimitPrice"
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
        <div class="modal-header">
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
            <button type="button" class="btn btn-sm fs-6 btn-primary" :disabled="!isValidLimitPrice"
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
    <div class="modal-dialog modal-dialog-centered">
      <div class="modal-content">
        <div class="modal-header">
          <h1 class="modal-title fs-6" id="PlaceStopLossOrderWindowLabel">
            {{ stopOrder.entrySide === 'BUY' ? 'SELL' : 'BUY' }} SL: {{ stopOrder.symbolLabel }}
          </h1>
          <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"
            :disabled="stopOrder.busy"></button>
        </div>
        <form @submit.prevent="submitStopLossOrder">
          <div class="modal-body">
            <p class="small text-secondary">Prices are filled once from LTP and SL points; manual edits are preserved.
              A matching pending stop is updated when possible; otherwise a new SL-LMT is placed.
              Manage remaining orders to prevent over-closing or reversing a position.</p>
            <div class="mb-3">
              <label for="StopLossLots" class="form-label mb-0">Lots / Quantity</label>
              <div class="input-group">
                <input type="number" id="StopLossLots" class="form-control" v-model="stopOrder.lots"
                  min="1" step="1" :disabled="stopOrder.busy" />
                <span class="input-group-text">{{ Number.isFinite(stopOrder.quantity) ? stopOrder.quantity : '-' }}</span>
              </div>
            </div>
            <div class="mb-3">
              <label for="StopLossLimitPrice" class="form-label mb-0">SL Limit Price</label>
              <input type="number" id="StopLossLimitPrice" class="form-control" v-model="stopOrder.limitPrice"
                min="0.05" step="0.05" :disabled="stopOrder.busy" />
            </div>
            <div>
              <label for="StopLossTriggerPrice" class="form-label mb-0">SL Trigger Price</label>
              <input type="number" id="StopLossTriggerPrice" class="form-control" v-model="stopOrder.triggerPrice"
                min="0.05" step="0.05" :disabled="stopOrder.busy" />
            </div>
            <div v-if="stopOrder.error || stopOrder.priceError || stopOrder.lotsError" class="text-danger small mt-2" role="alert">
              {{ stopOrder.error || stopOrder.priceError || stopOrder.lotsError }}
            </div>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn btn-sm fs-6 btn-secondary" data-bs-dismiss="modal"
              :disabled="stopOrder.busy">Cancel</button>
            <button type="submit" class="btn btn-sm fs-6 btn-primary" :disabled="!stopOrder.valid">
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
  wsConnectionState, productionAccountError, flattradePositionsStale,
  flattradePositionsLastUpdatedAt, lastMarketDataAt, brokerStreamHealth,
  masterPercentChange, spotNotificationMessages, systemNotices, riskRules, reconciliationRequired, riskSyncAvailable,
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
  todayExpirySymbol,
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
  netPnl, availableBalance, totalProfit, usedAmount,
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
const optionOrderValue = (ltp: string | number) => {
  const price = Number(ltp)
  const value = price * selectedQuantity.value
  return Number.isFinite(value) && price > 0 ? formatPrice(value) : '-'
}
const showPositionStopOrder = (position, quantity?: number) => {
  stopOrder.openPosition(position, quantity)
  const element = document.getElementById('PlaceStopLossOrderWindow')
  if (element) Modal.getOrCreateInstance(element).show()
}
const submitStopLossOrder = async () => {
  if (await stopOrder.submit()) {
    const element = document.getElementById('PlaceStopLossOrderWindow')
    if (element) Modal.getOrCreateInstance(element).hide()
  }
}
const lotsText = '1 to 10 contract lots';
const serverManagedNotice = computed(() =>
  `Server-managed orders place live NSE/BSE index derivatives trades (${lotsText} each). `
  + 'SL-LMT defaults On per symbol, creating one broker stop per verified lot independently of target trailing. '
  + 'Each entry order receives a mandatory aggregate SL-LMT and server-side virtual target trailing. '
  + 'Close All and position Exit send fresh market-like orders; cancel pending orders manually to prevent reopening or reversal. '
  + 'Verify each broker order and remember a triggered limit may remain unfilled. No daily loss limit is configured. '
  + 'Broker order status is synchronized automatically.')
const streamNotice = computed(() =>
  selectedBroker.value?.brokerName === 'Flattrade'
  && (!brokerStreamHealth.value.authenticated || wsConnectionState.value !== 'connected' || marketDataStale.value)
    ? `Broker stream ${brokerStreamHealth.value.connectionState}; browser connection ${wsConnectionState.value}; `
      + `market data is ${marketDataStale.value ? 'stale or unavailable' : 'current'}.`
    : null)
const formatPercent = (value) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
const marketDataStale = computed(
  () => !lastMarketDataAt.value || currentTime.value - lastMarketDataAt.value > 30_000
)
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
watch([serverManagedNotice, streamNotice, riskNotices], () => {
  systemNotices.value = [
    isServerManaged ? serverManagedNotice.value : null,
    streamNotice.value,
    ...riskNotices.value
  ].filter(Boolean)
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
.trade-controls {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  align-items: end;
  gap: 8px;
}

.trade-controls > div {
  min-width: 0;
}

@media (min-width: 1200px) {
  .trade-controls {
    grid-template-columns: minmax(150px, 1.4fr) minmax(155px, 1.4fr)
      minmax(100px, 0.9fr) minmax(125px, 1fr) minmax(135px, 1.1fr)
      repeat(3, minmax(80px, 0.65fr)) minmax(115px, 1fr);
  }
}
</style>
