<template>
  <div class="ui-page">
    <div class="ui-page-heading">
      <div>
        <h1>{{ t("menu.title") }}</h1>
        <p>{{ t("menu.subtitle") }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="admin-menu-bulk-import-toggle"
          aria-controls="menu-bulk-import"
          :aria-expanded="showBulkImport"
          class="btn-secondary"
          @click="showBulkImport = !showBulkImport"
        >
          <TableCellsIcon class="h-4 w-4" aria-hidden="true" />
          {{
            showBulkImport ? t("menu.import.collapse") : t("menu.import.toggle")
          }}
        </button>
        <button
          type="button"
          data-testid="admin-menu-deleted"
          class="btn-secondary"
          @click="showDeletedItems = true"
        >
          <TrashIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("deletedItems.open") }}
        </button>
        <button
          type="button"
          data-testid="admin-menu-add-item"
          class="btn-primary"
          @click="openAddItemModal()"
        >
          <PlusIcon class="h-4 w-4" aria-hidden="true" />
          {{ t("menu.addItem") }}
        </button>
      </div>
    </div>

    <div
      class="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]"
    >
      <CategoryPanel
        :categories="categories"
        :menu-items="menuUnknown ? null : menuItems"
        :selected-category-id="selectedCategoryId"
        :compact="isCompact"
        :deleting-id="deletingCategoryId"
        @select="selectedCategoryId = $event"
        @add-category="startAddCategory"
        @edit-category="startEditCategory"
        @delete-category="handleDeleteCategory"
        @reorder="reorderCategories"
      />

      <div class="flex min-w-0 flex-col gap-4">
        <!-- Bulk import: collapsed unless asked for; v-show keeps unsaved drafts -->
        <div
          v-show="showBulkImport"
          id="menu-bulk-import"
          class="space-y-4"
          data-testid="menu-bulk-import"
        >
          <section class="ui-panel p-4">
            <div
              v-if="isMarketProductGapContext"
              data-testid="market-product-gap-context"
              class="mb-4"
            >
              <h3 class="text-sm font-semibold text-ios-orange">
                {{ t("menu.marketGap.title") }}
              </h3>
              <p class="mt-1 text-sm text-ios-secondary">
                {{
                  t("menu.marketGap.body", {
                    market: marketGapName || t("menu.marketGap.market"),
                  })
                }}
              </p>
            </div>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <h2 class="text-base font-semibold">
                  {{ t("menu.import.title") }}
                </h2>
                <p class="mt-1 text-sm text-ios-secondary">
                  {{ t("menu.import.description") }}
                </p>
              </div>
              <button
                type="button"
                class="btn-ghost btn-sm"
                @click="loadMenuItemImportExample"
              >
                {{ t("menu.import.loadExample") }}
              </button>
            </div>

            <textarea
              v-model="menuItemImportText"
              rows="6"
              data-testid="menu-item-import-csv"
              class="mt-3 w-full font-mono"
              :aria-label="t('menu.import.title')"
              :placeholder="t('menu.import.placeholder')"
            />

            <div
              v-if="menuItemImportPreview.errors.length"
              class="mt-3 space-y-1"
              role="alert"
            >
              <p
                v-for="importError in menuItemImportPreview.errors"
                :key="importError"
                class="text-sm text-ios-red"
              >
                {{ importError }}
              </p>
            </div>
            <p
              v-if="menuItemImportError"
              class="mt-3 text-sm text-ios-red"
              role="alert"
            >
              {{ menuItemImportError }}
            </p>
            <div
              v-if="
                !menuItemImportPreview.errors.length &&
                menuItemImportPreview.rows.length
              "
              data-testid="menu-item-import-preview"
              class="mt-3"
            >
              <p class="text-sm font-semibold">
                {{
                  t("menu.import.previewReady", {
                    count: menuItemImportPreview.items.length,
                  })
                }}
                <span v-if="menuItemImportSkippedCount" class="text-ios-orange">
                  ·
                  {{
                    t("menu.import.previewSkipped", {
                      count: menuItemImportSkippedCount,
                    })
                  }}
                </span>
              </p>
              <div class="ui-table-scroll mt-2 max-h-72 overflow-y-auto">
                <table>
                  <thead>
                    <tr>
                      <th class="hidden sm:table-cell">
                        {{ t("menu.import.colRow") }}
                      </th>
                      <th>{{ t("menu.import.colName") }}</th>
                      <th class="hidden sm:table-cell">
                        {{ t("menu.import.colCategory") }}
                      </th>
                      <th class="!text-end">{{ t("menu.import.colPrice") }}</th>
                      <th>{{ t("menu.import.colStatus") }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in menuItemImportPreview.rows"
                      :key="row.line"
                      :data-status="row.errors.length ? 'error' : 'ok'"
                    >
                      <td class="hidden text-ios-secondary sm:table-cell">
                        {{ row.line }}
                      </td>
                      <td>{{ row.name }}</td>
                      <td class="hidden sm:table-cell">
                        {{ row.categoryName }}
                      </td>
                      <td class="whitespace-nowrap !text-end">
                        {{ row.item ? formatPrice(row.item.price) : row.price }}
                      </td>
                      <td>
                        <span
                          v-if="
                            !row.errors.length && menuItemNames.has(row.name)
                          "
                          data-testid="menu-item-import-duplicate"
                          class="text-ios-orange"
                        >
                          {{ t("menu.import.statusDuplicate") }}
                        </span>
                        <span
                          v-else-if="!row.errors.length"
                          class="text-ios-green"
                        >
                          {{ t("menu.import.statusOk") }}
                        </span>
                        <span
                          v-for="rowError in row.errors"
                          v-else
                          :key="rowError"
                          class="block text-ios-red"
                        >
                          {{ rowError }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <p
              v-if="menuItemImportResult"
              data-testid="menu-item-import-success"
              class="mt-3 text-sm text-ios-green"
              role="status"
            >
              {{
                t("menu.import.successBanner", { count: menuItemImportResult })
              }}
              <span v-if="menuItemImportText.trim()">
                {{ t("menu.import.retryHint") }}
              </span>
            </p>
            <div
              v-if="showMarketProductGapNextStep"
              data-testid="market-product-gap-next-step"
              class="mt-3 text-sm"
            >
              <p>
                {{
                  t("menu.marketGap.next", {
                    market: marketGapName || t("menu.marketGap.market"),
                  })
                }}
              </p>
              <button
                type="button"
                data-testid="market-product-gap-return"
                class="btn-secondary btn-sm mt-2"
                @click="returnToMarketReadiness"
              >
                {{ t("menu.marketGap.return") }}
              </button>
            </div>

            <div class="mt-4 flex justify-end">
              <button
                type="button"
                data-testid="menu-item-import-submit"
                class="btn-secondary"
                :disabled="
                  isImportingMenuItems ||
                  menuItemImportPreview.items.length === 0
                "
                @click="importMenuItemsFromCsv"
              >
                {{
                  isImportingMenuItems
                    ? t("menu.import.submitting")
                    : menuItemImportPreview.items.length
                      ? t("menu.import.submitCount", {
                          count: menuItemImportPreview.items.length,
                        })
                      : t("menu.import.submit")
                }}
              </button>
            </div>
          </section>

          <ImageAssistedMenuImport
            :key="imageImportRound"
            :categories="categories"
            :source-images="imageMenuSourceImages"
            :is-publishing="isPublishingImageMenu"
            :upload-error="imageMenuUploadError"
            :publish-error="imageMenuPublishError"
            :errors="imageMenuErrors"
            :category-errors="imageMenuCategoryErrors"
            @select-images="uploadImageMenuSources"
            @publish="publishImageAssistedMenu"
          />
        </div>

        <div class="ui-toolbar">
          <h2 class="text-base font-semibold">
            {{ currentCategoryName }}
            <span
              v-if="!menuUnknown"
              class="ms-1 text-sm font-normal text-ios-secondary"
            >
              {{
                t("menu.itemsHeader.itemCount", { count: filteredItems.length })
              }}
            </span>
          </h2>
          <div class="relative ms-auto min-w-48 flex-1 sm:max-w-xs">
            <MagnifyingGlassIcon
              class="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ios-tertiary"
              aria-hidden="true"
            />
            <input
              v-model="searchQuery"
              data-testid="admin-menu-search"
              type="search"
              :placeholder="t('menu.searchPlaceholder')"
              :aria-label="t('menu.searchPlaceholder')"
              class="w-full !pl-10"
            />
          </div>
          <div class="ui-tabs" role="group" :aria-label="t('menu.filterLabel')">
            <button
              v-for="filter in statusFilters"
              :key="filter.value"
              type="button"
              :data-testid="`admin-menu-filter-${filter.value}`"
              :aria-pressed="statusFilter === filter.value"
              @click="statusFilter = filter.value"
            >
              {{ filter.label }}
              <span v-if="filter.count" class="tabular-nums">
                {{ filter.count }}
              </span>
            </button>
          </div>
        </div>

        <!-- Phones: plain list, the page itself scrolls (no nested scroller) -->
        <div
          v-if="isCompact && filteredItems.length > 0"
          data-testid="menu-compact-list"
          class="ui-panel divide-y divide-ios-separator overflow-hidden"
        >
          <MenuItemCard
            v-for="menuItem in filteredItems"
            :key="menuItem.id"
            compact
            :item="menuItem"
            :category-name="
              selectedCategoryId === null
                ? getCategoryName(menuItem.categoryId)
                : undefined
            "
            :highlighted="menuItem.id === highlightedItemId"
            @edit="editMenuItem"
            @toggle-status="toggleStatus"
            @delete="handleDeleteMenuItem"
          />
        </div>

        <VirtualMenuGrid
          v-else-if="filteredItems.length > 0"
          ref="menuGridRef"
          :menu-items="filteredItems"
          :item-height="180"
          :columns-count="3"
          :buffer-size="3"
        >
          <template #default="{ menuItem }">
            <MenuItemCard
              :item="menuItem"
              :category-name="
                selectedCategoryId === null
                  ? getCategoryName(menuItem.categoryId)
                  : undefined
              "
              :highlighted="menuItem.id === highlightedItemId"
              @edit="editMenuItem"
              @toggle-status="toggleStatus"
              @delete="handleDeleteMenuItem"
            />
          </template>
        </VirtualMenuGrid>

        <div
          v-else-if="isLoading"
          class="grid gap-4 md:grid-cols-2 xl:grid-cols-3"
          role="status"
          :aria-label="t('common.loading')"
        >
          <div v-for="n in 6" :key="n" class="ui-skeleton h-40" />
        </div>

        <LoadError
          v-else-if="loadFailed && !menuItems.length"
          class="ui-panel"
          :title="t('menu.errors.fetchFailed')"
          @retry="fetchMenu"
        />

        <div v-else-if="hasFilters" class="ui-panel ui-empty-state">
          <MagnifyingGlassIcon aria-hidden="true" />
          <h3>{{ t("menu.empty.filteredTitle") }}</h3>
          <p class="text-sm text-ios-secondary">
            {{ t("menu.empty.filteredSubtitle") }}
          </p>
          <button
            type="button"
            data-testid="admin-menu-clear-filters"
            class="btn-secondary mt-2"
            @click="clearFilters"
          >
            {{ t("menu.empty.clearFilters") }}
          </button>
        </div>

        <div v-else class="ui-panel ui-empty-state">
          <CakeIcon aria-hidden="true" />
          <h3>{{ t("menu.empty.title") }}</h3>
          <p class="text-sm text-ios-secondary">
            {{ t("menu.empty.subtitle") }}
          </p>
          <div class="mt-2 flex flex-wrap justify-center gap-2">
            <button
              v-if="!showBulkImport"
              type="button"
              data-testid="admin-menu-bulk-import-empty"
              class="btn-secondary"
              @click="showBulkImport = true"
            >
              <TableCellsIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("menu.import.toggle") }}
            </button>
            <button
              type="button"
              data-testid="admin-menu-add-item-empty"
              class="btn-secondary"
              @click="openAddItemModal()"
            >
              <PlusIcon class="h-4 w-4" aria-hidden="true" />
              {{ t("menu.addItem") }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <CategoryEditForm
      v-if="showCategoryEditForm"
      :next-sort-order="
        categories.length
          ? Math.max(...categories.map((c) => c.sortOrder)) + 1
          : 0
      "
      :editing-category="editingCategory"
      :categories="categories"
      :saving="isSavingCategory"
      @save="handleSaveCategory"
      @cancel="cancelCategoryEdit"
    />

    <DeletedItemsModal
      v-if="showDeletedItems"
      :title="t('deletedItems.menuTitle')"
      :hint="t('deletedItems.menuHint')"
      :list-url="`/menu/${restaurantId}/items/deleted`"
      item-url="/menu/items"
      :describe="describeDeletedItem"
      @restored="fetchMenu"
      @close="showDeletedItems = false"
    />

    <!-- z-index keeps the "discard changes?" question above this dialog. -->
    <AppDialog
      :open="showMenuItemModal"
      :title="editingMenuItem ? t('menu.editItem') : t('menu.addItem')"
      size="lg"
      form
      persistent
      data-testid="item-modal"
      @close="requestCloseMenuItemModal"
      @submit="handleSaveMenuItem"
    >
      <!-- Concurrent-edit prompt: someone changed this item while the form was
           open, so the save was refused (#85). -->
      <div
        v-if="menuItemConflict"
        ref="conflictBox"
        data-testid="menu-item-conflict"
        data-status="conflict"
        role="alert"
        class="mb-6 rounded-2xl bg-ios-orange-soft p-4"
      >
        <p class="text-sm font-semibold">{{ t("menu.conflict.title") }}</p>
        <p class="mt-1 text-sm text-ios-secondary">
          {{
            menuItemConflict.removed
              ? t("menu.conflict.removed")
              : t("menu.conflict.message", { name: menuItemConflict.name })
          }}
        </p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            v-if="!menuItemConflict.removed"
            type="button"
            data-testid="menu-item-conflict-reload"
            class="btn-primary btn-sm"
            @click="reloadConflictedMenuItem"
          >
            {{ t("menu.conflict.reload") }}
          </button>
          <button
            type="button"
            data-testid="menu-item-conflict-dismiss"
            class="btn-secondary btn-sm"
            @click="
              menuItemConflict.removed
                ? closeMenuItemModal()
                : (menuItemConflict = null)
            "
          >
            {{
              menuItemConflict.removed
                ? t("common.close")
                : t("menu.conflict.keepEditing")
            }}
          </button>
        </div>
      </div>

      <!-- What the merge did, after the owner reloaded (#85). -->
      <div
        v-if="menuItemMergeSummary"
        data-testid="menu-item-merge-summary"
        data-status="merged"
        role="status"
        class="mb-6 rounded-2xl bg-ios-blue-soft p-4"
      >
        <p class="text-sm font-semibold">
          {{ t("menu.conflict.mergedTitle") }}
        </p>
        <ul class="mt-1 space-y-1 text-sm text-ios-secondary">
          <li
            v-if="menuItemMergeSummary.overridden.length"
            data-testid="menu-item-merge-overridden"
            class="text-ios-orange"
          >
            {{
              t("menu.conflict.mergedOverridden", {
                fields: menuItemMergeSummary.overridden.join("、"),
              })
            }}
          </li>
          <li
            v-if="menuItemMergeSummary.kept.length"
            data-testid="menu-item-merge-kept"
          >
            {{
              t("menu.conflict.mergedKept", {
                fields: menuItemMergeSummary.kept.join("、"),
              })
            }}
          </li>
          <li
            v-if="menuItemMergeSummary.applied.length"
            data-testid="menu-item-merge-applied"
          >
            {{
              t("menu.conflict.mergedApplied", {
                fields: menuItemMergeSummary.applied.join("、"),
              })
            }}
          </li>
          <li
            v-if="
              !menuItemMergeSummary.kept.length &&
              !menuItemMergeSummary.applied.length &&
              !menuItemMergeSummary.overridden.length
            "
            data-testid="menu-item-merge-noop"
          >
            {{ t("menu.conflict.mergedNoChanges") }}
          </li>
        </ul>
      </div>

      <div class="space-y-8">
        <section class="space-y-4">
          <h3 class="text-base font-semibold">
            {{ t("menu.form.sections.basics") }}
          </h3>
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <label class="label" for="menuview-field-1">
                {{ t("menu.form.itemName") }} *
              </label>
              <input
                id="menuview-field-1"
                ref="itemNameInput"
                v-model="menuItemForm.name"
                data-testid="menu-item-name-input"
                type="text"
                required
                autofocus
                class="w-full"
              />
              <p
                v-if="duplicateItemName"
                role="status"
                class="mt-1 text-sm text-ios-orange"
              >
                {{ t("menu.form.duplicateItem") }}
              </p>
            </div>
            <div>
              <div class="flex flex-wrap items-center justify-between gap-1">
                <label class="label" for="menuview-field-5">
                  {{ t("menu.form.category") }} *
                </label>
                <button
                  type="button"
                  class="btn-ghost btn-sm"
                  data-testid="menu-item-add-category"
                  @click="startAddCategory"
                >
                  <PlusIcon class="h-4 w-4" aria-hidden="true" />
                  {{ t("menu.addCategory") }}
                </button>
              </div>
              <select
                id="menuview-field-5"
                v-model="menuItemForm.categoryId"
                data-testid="menu-item-category-select"
                required
                class="w-full"
              >
                <option value="">{{ t("menu.form.selectCategory") }}</option>
                <option
                  v-for="category in categories"
                  :key="category.id"
                  :value="category.id"
                >
                  {{ category.name }}
                </option>
              </select>
            </div>
            <div>
              <label class="label" for="menuview-field-2">
                {{ t("menu.form.nameEn") }}
              </label>
              <input
                id="menuview-field-2"
                v-model="menuItemForm.nameEn"
                type="text"
                class="w-full"
              />
            </div>
            <div class="sm:col-span-2">
              <label class="label" for="menuview-field-7">
                {{ t("menu.form.description") }}
              </label>
              <textarea
                id="menuview-field-7"
                v-model="menuItemForm.description"
                rows="2"
                class="w-full"
              />
            </div>
          </div>
        </section>

        <section class="space-y-3" data-status="image-upload">
          <h3 class="text-base font-semibold">
            {{ t("menu.form.sections.photo") }}
          </h3>
          <div class="flex flex-wrap items-center gap-3">
            <img
              v-if="currentImagePreview"
              :src="currentImagePreview"
              :alt="menuItemForm.name || t('menu.form.image')"
              class="h-20 w-20 rounded-2xl object-cover"
            />
            <input
              ref="imageFileInput"
              type="file"
              class="sr-only"
              tabindex="-1"
              accept="image/jpeg,image/png,image/webp,image/gif"
              data-testid="menu-item-image-input"
              @change="handleImageFileSelected"
            />
            <button
              type="button"
              class="btn-secondary"
              :disabled="imageUploadState === 'uploading'"
              @click="imageFileInput?.click()"
            >
              <PhotoIcon class="h-4 w-4" aria-hidden="true" />
              {{
                currentImagePreview
                  ? t("menu.upload.changeImage")
                  : t("menu.upload.selectFile")
              }}
            </button>
            <span
              v-if="imageUploadState === 'uploading'"
              data-status="uploading"
              role="status"
              class="text-sm text-ios-secondary"
            >
              {{ t("menu.upload.uploading") }}
            </span>
            <span
              v-else-if="imageUploadState === 'success'"
              data-status="success"
              role="status"
              class="text-sm text-ios-green"
            >
              {{ t("menu.upload.uploaded") }}
            </span>
            <span
              v-else-if="imageUploadState === 'error'"
              data-status="error"
              role="alert"
              class="text-sm text-ios-red"
            >
              {{ t("menu.upload.failed") }}
            </span>
          </div>
          <p
            v-if="imageUploadState === 'error' && imageUploadError"
            class="text-xs text-ios-red"
          >
            {{ imageUploadError }}
          </p>
          <p v-else class="text-xs text-ios-secondary">
            {{ t("menu.upload.photoHint") }}
          </p>
        </section>

        <section class="space-y-4">
          <h3 class="text-base font-semibold">
            {{ t("menu.form.sections.pricing") }}
          </h3>
          <div class="grid gap-4 sm:grid-cols-3">
            <div>
              <label class="label" for="menuview-field-4">
                {{ t("menu.form.price") }} *
              </label>
              <div class="flex items-center gap-2">
                <span class="text-sm text-ios-secondary">{{
                  currencySymbol
                }}</span>
                <input
                  id="menuview-field-4"
                  v-model.number="menuItemForm.price"
                  data-testid="menu-item-price-input"
                  type="number"
                  :step="inputStep"
                  min="1"
                  required
                  class="w-full min-w-0"
                  @focus="($event.target as HTMLInputElement).select()"
                />
              </div>
            </div>
            <div>
              <label class="label" for="menuview-field-3">
                {{ t("menu.form.originalPrice") }}
              </label>
              <div class="flex items-center gap-2">
                <span class="text-sm text-ios-secondary">{{
                  currencySymbol
                }}</span>
                <input
                  id="menuview-field-3"
                  v-model.number="menuItemForm.originalPrice"
                  type="number"
                  :step="inputStep"
                  min="0"
                  class="w-full min-w-0"
                />
              </div>
            </div>
            <!-- Owner-only; blank = not set, 0 = free. -->
            <div>
              <label class="label" for="menuview-field-cost">
                {{ t("menu.form.costPrice") }}
              </label>
              <div class="flex items-center gap-2">
                <span class="text-sm text-ios-secondary">{{
                  currencySymbol
                }}</span>
                <input
                  id="menuview-field-cost"
                  v-model.number="menuItemForm.costPrice"
                  data-testid="menu-item-cost-input"
                  type="number"
                  :step="inputStep"
                  min="0"
                  class="w-full min-w-0"
                />
              </div>
            </div>
          </div>
          <label class="flex items-center justify-between gap-4 text-sm">
            {{ t("menu.form.isAvailable") }}
            <input
              v-model="menuItemForm.isAvailable"
              type="checkbox"
              role="switch"
              class="ui-switch"
            />
          </label>
          <div class="grid gap-4 sm:grid-cols-2">
            <label class="label">
              {{ t("menu.form.inventoryCount") }}
              <input
                v-model.number="menuItemForm.inventoryCount"
                data-testid="inventory-count-input"
                type="number"
                min="0"
                class="mt-1.5 w-full"
              />
            </label>
            <label class="label">
              {{ t("menu.form.minInventoryAlert") }}
              <input
                v-model.number="menuItemForm.minInventoryAlert"
                data-testid="min-inventory-alert-input"
                type="number"
                min="0"
                class="mt-1.5 w-full"
              />
            </label>
          </div>
        </section>

        <section class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="text-base font-semibold">
              {{ t("menu.form.options") }}
            </h3>
            <div
              v-if="optionSourceItems.length && !usesSharedOptionGroups"
              class="flex flex-wrap items-center gap-2"
            >
              <select
                v-model="optionSourceId"
                data-testid="option-source-select"
                :aria-label="t('menu.form.copyOptionsFrom')"
              >
                <option value="">{{ t("menu.form.copyOptionsFrom") }}</option>
                <option
                  v-for="source in optionSourceItems"
                  :key="source.id"
                  :value="source.id"
                >
                  {{ source.name }}
                </option>
              </select>
              <button
                type="button"
                data-testid="copy-options"
                :disabled="optionSourceId === ''"
                class="btn-secondary btn-sm"
                @click="applyOptionsFromSource"
              >
                {{ t("menu.form.copyOptionsApply") }}
              </button>
            </div>
          </div>
          <p
            v-if="optionsError"
            ref="optionsErrorBox"
            class="ui-field-error"
            role="alert"
          >
            {{ optionsError }}
          </p>
          <MenuItemOptionGroups
            v-if="usesSharedOptionGroups"
            v-model="itemOptionGroups"
            :library="optionGroupLibrary"
          />
          <div v-else class="divide-y divide-ios-separator">
            <div v-if="editingMenuItem" class="pb-4">
              <p class="text-xs text-ios-secondary">
                {{ t("menu.form.switchToSharedHint") }}
              </p>
              <button
                type="button"
                data-testid="switch-to-shared-groups"
                class="btn-secondary btn-sm mt-2"
                :disabled="loadingItemGroups"
                :aria-busy="loadingItemGroups"
                @click="switchToSharedOptionGroups"
              >
                {{ t("menu.form.switchToShared") }}
              </button>
            </div>

            <div class="space-y-3 py-4">
              <div class="flex items-center justify-between gap-3">
                <h4 class="text-sm font-semibold">
                  {{ t("menu.form.optionSizes") }}
                </h4>
                <button
                  type="button"
                  data-testid="add-size-option"
                  class="btn-ghost btn-sm"
                  @click="addSizeOption"
                >
                  <PlusIcon class="h-4 w-4" aria-hidden="true" />
                  {{ t("common.add") }}
                </button>
              </div>
              <div
                v-for="(size, index) in menuItemForm.sizes"
                :key="size.id"
                class="flex flex-wrap items-end gap-2"
              >
                <label
                  :for="`size-name-${size.id}`"
                  class="label min-w-40 flex-1"
                >
                  {{ t("menu.form.optionName") }}
                  <input
                    :id="`size-name-${size.id}`"
                    v-model="size.name"
                    type="text"
                    class="mt-1.5 w-full"
                  />
                </label>
                <label :for="`size-price-${size.id}`" class="label w-28">
                  {{ t("menu.form.price") }}
                  <input
                    :id="`size-price-${size.id}`"
                    v-model.number="size.priceAdjustment"
                    type="number"
                    :step="inputStep"
                    class="mt-1.5 w-full"
                  />
                </label>
                <label class="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    v-model="size.isDefault"
                    type="checkbox"
                    role="switch"
                    class="ui-switch"
                  />
                  {{ t("menu.form.defaultOption") }}
                </label>
                <RowActions
                  :index="index"
                  :length="menuItemForm.sizes.length"
                  :up-testid="`move-size-up-${index}`"
                  :down-testid="`move-size-down-${index}`"
                  @move="moveSizeOption(index, $event)"
                  @remove="removeSizeOption(index)"
                />
              </div>
            </div>

            <div class="space-y-3 py-4">
              <div class="flex items-center justify-between gap-3">
                <h4 class="text-sm font-semibold">
                  {{ t("menu.form.optionAddOns") }}
                </h4>
                <button
                  type="button"
                  data-testid="add-addon-option"
                  class="btn-ghost btn-sm"
                  @click="addAddOnOption"
                >
                  <PlusIcon class="h-4 w-4" aria-hidden="true" />
                  {{ t("common.add") }}
                </button>
              </div>
              <div
                v-for="(addOn, index) in menuItemForm.addOns"
                :key="addOn.id"
                class="flex flex-wrap items-end gap-2"
              >
                <label
                  :for="`addon-name-${addOn.id}`"
                  class="label min-w-40 flex-1"
                >
                  {{ t("menu.form.optionName") }}
                  <input
                    :id="`addon-name-${addOn.id}`"
                    v-model="addOn.name"
                    type="text"
                    class="mt-1.5 w-full"
                  />
                </label>
                <label :for="`addon-price-${addOn.id}`" class="label w-28">
                  {{ t("menu.form.price") }}
                  <input
                    :id="`addon-price-${addOn.id}`"
                    v-model.number="addOn.price"
                    type="number"
                    :step="inputStep"
                    min="0"
                    class="mt-1.5 w-full"
                  />
                </label>
                <label :for="`addon-max-${addOn.id}`" class="label w-28">
                  {{ t("menu.form.optionMaxQuantity") }}
                  <input
                    :id="`addon-max-${addOn.id}`"
                    v-model.number="addOn.maxQuantity"
                    :data-testid="`addon-max-quantity-${index}`"
                    type="number"
                    min="1"
                    step="1"
                    class="mt-1.5 w-full"
                  />
                </label>
                <label class="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    v-model="addOn.available"
                    type="checkbox"
                    role="switch"
                    class="ui-switch"
                  />
                  {{ t("menu.form.isAvailable") }}
                </label>
                <RowActions
                  :index="index"
                  :length="menuItemForm.addOns.length"
                  :up-testid="`move-addon-up-${index}`"
                  :down-testid="`move-addon-down-${index}`"
                  @move="moveAddOnOption(index, $event)"
                  @remove="removeAddOnOption(index)"
                />
              </div>
            </div>

            <div class="space-y-3 pt-4">
              <div class="flex items-center justify-between gap-3">
                <h4 class="text-sm font-semibold">
                  {{ t("menu.form.optionGroups") }}
                </h4>
                <button
                  type="button"
                  data-testid="add-customization-group"
                  class="btn-ghost btn-sm"
                  @click="addCustomizationGroup"
                >
                  <PlusIcon class="h-4 w-4" aria-hidden="true" />
                  {{ t("common.add") }}
                </button>
              </div>
              <div
                v-for="(group, groupIndex) in menuItemForm.customizations"
                :key="group.id"
                class="space-y-3 pb-3"
              >
                <div class="flex flex-wrap items-end gap-2">
                  <label
                    :for="`group-name-${group.id}`"
                    class="label min-w-40 flex-1"
                  >
                    {{ t("menu.form.optionGroupName") }}
                    <input
                      :id="`group-name-${group.id}`"
                      v-model="group.name"
                      type="text"
                      class="mt-1.5 w-full"
                    />
                  </label>
                  <label :for="`group-type-${group.id}`" class="label w-32">
                    {{ t("optionGroups.typeLabel") }}
                    <select
                      :id="`group-type-${group.id}`"
                      v-model="group.type"
                      class="mt-1.5 w-full"
                    >
                      <option value="single">
                        {{ t("menu.form.singleChoice") }}
                      </option>
                      <option value="multiple">
                        {{ t("menu.form.multipleChoice") }}
                      </option>
                    </select>
                  </label>
                  <label
                    v-if="group.type === 'multiple'"
                    :for="`group-max-${group.id}`"
                    class="label w-28"
                  >
                    {{ t("menu.form.optionMaxSelections") }}
                    <input
                      :id="`group-max-${group.id}`"
                      v-model.number="group.maxSelections"
                      :data-testid="`group-max-selections-${groupIndex}`"
                      type="number"
                      min="1"
                      step="1"
                      class="mt-1.5 w-full"
                    />
                  </label>
                  <label class="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      v-model="group.required"
                      type="checkbox"
                      role="switch"
                      class="ui-switch"
                    />
                    {{ t("menu.form.requiredOption") }}
                  </label>
                  <RowActions
                    :index="groupIndex"
                    :length="menuItemForm.customizations.length"
                    :up-testid="`move-group-up-${groupIndex}`"
                    :down-testid="`move-group-down-${groupIndex}`"
                    @move="moveCustomizationGroup(groupIndex, $event)"
                    @remove="removeCustomizationGroup(groupIndex)"
                  />
                </div>
                <!-- Indented: these belong to the group above. -->
                <div class="space-y-2 ps-4 sm:ps-6">
                  <div
                    v-for="(choice, choiceIndex) in group.choices"
                    :key="choice.id"
                    class="flex flex-wrap items-end gap-2"
                  >
                    <label
                      :for="`choice-name-${group.id}-${choice.id}`"
                      class="label min-w-40 flex-1"
                    >
                      {{ t("menu.form.optionChoiceName") }}
                      <input
                        :id="`choice-name-${group.id}-${choice.id}`"
                        v-model="choice.name"
                        type="text"
                        class="mt-1.5 w-full"
                      />
                    </label>
                    <label
                      :for="`choice-price-${group.id}-${choice.id}`"
                      class="label w-28"
                    >
                      {{ t("menu.form.price") }}
                      <input
                        :id="`choice-price-${group.id}-${choice.id}`"
                        v-model.number="choice.priceAdjustment"
                        type="number"
                        :step="inputStep"
                        class="mt-1.5 w-full"
                      />
                    </label>
                    <label class="flex min-h-11 items-center gap-2 text-sm">
                      <input
                        v-model="choice.isDefault"
                        type="checkbox"
                        role="switch"
                        class="ui-switch"
                      />
                      {{ t("menu.form.defaultOption") }}
                    </label>
                    <RowActions
                      :index="choiceIndex"
                      :length="group.choices.length"
                      :up-testid="`move-choice-up-${groupIndex}-${choiceIndex}`"
                      :down-testid="`move-choice-down-${groupIndex}-${choiceIndex}`"
                      @move="
                        moveCustomizationChoice(groupIndex, choiceIndex, $event)
                      "
                      @remove="
                        removeCustomizationChoice(groupIndex, choiceIndex)
                      "
                    />
                  </div>
                  <button
                    type="button"
                    class="btn-ghost btn-sm"
                    @click="addCustomizationChoice(groupIndex)"
                  >
                    <PlusIcon class="h-4 w-4" aria-hidden="true" />
                    {{ t("menu.form.addChoice") }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <details>
          <summary class="cursor-pointer py-2 text-base font-semibold">
            {{ t("menu.form.sections.more") }}
          </summary>
          <div class="space-y-4 pt-3">
            <label class="flex items-center justify-between gap-4 text-sm">
              {{ t("menu.form.featuredItem") }}
              <input
                v-model="menuItemForm.isFeatured"
                type="checkbox"
                role="switch"
                class="ui-switch"
              />
            </label>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="label" for="menuview-field-6">
                  {{ t("menu.form.catalogType") }}
                </label>
                <select
                  id="menuview-field-6"
                  v-model="menuItemForm.catalogType"
                  class="w-full"
                >
                  <option value="menu_item">
                    {{ t("menu.form.typeDish") }}
                  </option>
                  <option value="product">
                    {{ t("menu.form.typeProduct") }}
                  </option>
                </select>
              </div>
              <div>
                <label class="label" for="menuview-field-8">
                  {{ t("menu.form.sortOrder") }}
                </label>
                <input
                  id="menuview-field-8"
                  v-model.number="menuItemForm.sortOrder"
                  type="number"
                  min="0"
                  class="w-full"
                />
              </div>
              <label class="label">
                {{ t("menu.form.spiceLevel") }}
                <input
                  v-model.number="menuItemForm.spiceLevel"
                  type="number"
                  min="0"
                  max="5"
                  class="mt-1.5 w-full"
                />
              </label>
              <label class="label">
                {{ t("menu.form.preparationTime") }}
                <input
                  v-model.number="menuItemForm.preparationTime"
                  type="number"
                  min="1"
                  class="mt-1.5 w-full"
                />
              </label>
              <label class="label">
                {{ t("menu.form.calories") }}
                <input
                  v-model.number="menuItemForm.calories"
                  type="number"
                  min="0"
                  class="mt-1.5 w-full"
                />
              </label>
              <label class="label">
                {{ t("menu.form.ingredients") }}
                <input
                  v-model="menuItemForm.ingredients"
                  type="text"
                  class="mt-1.5 w-full"
                />
              </label>
              <label class="label">
                {{ t("menu.form.tags") }}
                <input
                  v-model="menuItemForm.tagsText"
                  type="text"
                  :placeholder="t('menu.form.tagsPlaceholder')"
                  class="mt-1.5 w-full"
                />
              </label>
              <label class="label">
                {{ t("menu.form.keywords") }}
                <input
                  v-model="menuItemForm.keywords"
                  type="text"
                  class="mt-1.5 w-full"
                />
              </label>
            </div>
            <fieldset>
              <legend class="label">{{ t("menu.form.dietaryInfo") }}</legend>
              <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label
                  v-for="diet in dietaryFields"
                  :key="diet.key"
                  class="flex items-center gap-2 text-sm"
                >
                  <input
                    v-model="menuItemForm.dietaryInfo[diet.key]"
                    type="checkbox"
                  />
                  {{ t(diet.label) }}
                </label>
              </div>
            </fieldset>
            <label class="label">
              {{ t("menu.form.allergens") }}
              <input
                v-model="menuItemForm.allergensText"
                type="text"
                :placeholder="t('menu.form.allergensPlaceholder')"
                class="mt-1.5 w-full"
              />
            </label>
          </div>
        </details>
      </div>

      <template #footer>
        <button
          type="button"
          data-testid="menu-item-cancel"
          class="btn-secondary"
          @click="requestCloseMenuItemModal"
        >
          {{ t("common.cancel") }}
        </button>
        <button
          type="submit"
          data-testid="menu-item-submit"
          :disabled="isSavingMenuItem || imageUploadState === 'uploading'"
          :aria-busy="isSavingMenuItem"
          class="btn-primary"
        >
          {{
            isSavingMenuItem
              ? t("common.saving")
              : editingMenuItem
                ? t("menu.form.update")
                : t("menu.form.add")
          }}
        </button>
        <button
          v-if="!editingMenuItem"
          type="submit"
          value="next"
          data-testid="menu-item-save-next"
          :disabled="isSavingMenuItem || imageUploadState === 'uploading'"
          class="btn-secondary"
        >
          {{ t("menu.form.saveNext") }}
        </button>
      </template>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch, nextTick } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "@/i18n";
import { useCurrency } from "@/composables/useCurrency";
import { useMenuManagement } from "@/composables/useMenuManagement";
import { getAuthToken } from "@/utils/authTokenProvider";
import {
  useImageUpload,
  type ImageVariants,
} from "@/composables/useImageUpload";
import type {
  CategoryData,
  MenuItemData,
} from "@/composables/useMenuManagement";
import DeletedItemsModal from "@/components/common/DeletedItemsModal.vue";
import CategoryPanel from "@/components/menu/CategoryPanel.vue";
import CategoryEditForm from "@/components/menu/CategoryEditForm.vue";
import MenuItemCard from "@/components/menu/MenuItemCard.vue";
import { useIsCompactViewport } from "@/composables/useIsCompactViewport";
import MenuItemOptionGroups from "@/components/menu/MenuItemOptionGroups.vue";
import ImageAssistedMenuImport from "@/components/menu/ImageAssistedMenuImport.vue";
import {
  useOptionGroups,
  type MenuItemOptionGroupLink,
} from "@/composables/useOptionGroups";
import VirtualMenuGrid from "@/components/VirtualMenuGrid.vue";
import type { VirtualMenuGridInstance } from "@/components/VirtualMenuGrid.vue";
import {
  PlusIcon,
  MagnifyingGlassIcon,
  CakeIcon,
  PhotoIcon,
  TableCellsIcon,
  TrashIcon,
} from "@heroicons/vue/24/outline";
import AppDialog from "@makanmasak/shared/components/AppDialog.vue";
import LoadError from "@makanmasak/shared/components/LoadError.vue";
import { useConfirmModal } from "@makanmasak/shared/composables/useConfirmModal";
import { useToast } from "vue-toastification";
import RowActions from "@/components/menu/RowActions.vue";
import { isOrderable } from "@/components/menu/availability";
import { useDiscardGuard } from "@/components/menu/discardGuard";
import {
  buildMenuItemImportTemplate,
  parseMenuItemImport,
  buildMenuItemImportRetryText,
} from "@/utils/menuItemImport";
import {
  validateImageAssistedMenuItems,
  validateImageAssistedMenuCategories,
  type ImageAssistedMenuItemErrors,
  type ImageMenuCategoryErrors,
  type ImageMenuCategoryDraft,
} from "@/utils/imageAssistedMenuImport";

type NumericFormValue = number | "" | null | undefined;
type SizeOptionForm = {
  id: string;
  name: string;
  priceAdjustment: NumericFormValue;
  isDefault: boolean;
};
type AddOnOptionForm = {
  id: string;
  name: string;
  price: NumericFormValue;
  maxQuantity: NumericFormValue;
  available: boolean;
};
type CustomizationChoiceForm = {
  id: string;
  name: string;
  priceAdjustment: NumericFormValue;
  isDefault: boolean;
};
type CustomizationGroupForm = {
  id: string;
  name: string;
  type: "single" | "multiple";
  required: boolean;
  maxSelections: NumericFormValue;
  choices: CustomizationChoiceForm[];
};

const { t } = useI18n();
const isCompact = useIsCompactViewport();
const { inputStep, currencyCode, currencySymbol, formatPrice } = useCurrency();
const toast = useToast();
const { confirm } = useConfirmModal();
const route = useRoute();
const router = useRouter();
const {
  categories,
  menuItems,
  isLoading,
  loadFailed,
  selectedCategoryId,
  filteredItemsByCategory,
  getCategoryName,
  fetchMenu,
  saveCategory,
  deleteCategory,
  reorderCategories,
  saveMenuItem,
  importMenuItems,
  createImageAssistedCategories,
  deleteMenuItem,
  toggleMenuItemStatus,
  restaurantId,
} = useMenuManagement();

// ── Local UI State ──
const searchQuery = ref("");
const statusFilter = ref<"all" | "available" | "unavailable">("all");
const showCategoryEditForm = ref(false);
const editingCategory = ref<CategoryData | null>(null);
const showMenuItemModal = ref(false);
const showDeletedItems = ref(false);
const editingMenuItem = ref<MenuItemData | null>(null);
const previousImageId = ref<string | null>(null);
const menuGridRef = ref<VirtualMenuGridInstance | null>(null);
const highlightedItemId = ref<number | null>(null);
const menuItemImportText = ref("");
const menuItemImportError = ref("");
const menuItemImportResult = ref<number | null>(null);
const isImportingMenuItems = ref(false);
const imageMenuSourceImages = ref<string[]>([]);
const imageMenuUploadError = ref("");
const imageMenuPublishError = ref("");
const imageMenuErrors = ref<ImageAssistedMenuItemErrors>({});
const imageMenuCategoryErrors = ref<ImageMenuCategoryErrors>({});
const imageMenuCreatedCategoryIds = new Map<string, number>();
const isPublishingImageMenu = ref(false);
const imageImportRound = ref(0);
const hasCompletedMarketProductGap = ref(false);
const imageFileInput = ref<HTMLInputElement | null>(null);
const {
  upload: uploadImage,
  reset: resetImageUpload,
  state: imageUploadState,
  errorMessage: imageUploadError,
} = useImageUpload();

const menuItemForm = ref({
  name: "",
  nameEn: "",
  description: "",
  price: 0,
  originalPrice: undefined as number | undefined,
  costPrice: undefined as number | undefined,
  ingredients: "",
  spiceLevel: 0,
  preparationTime: 15,
  calories: undefined as number | undefined,
  tagsText: "",
  keywords: "",
  allergensText: "",
  dietaryInfo: {
    vegetarian: false,
    vegan: false,
    halal: false,
    glutenFree: false,
    dairyFree: false,
    nutFree: false,
    seafoodFree: false,
    organic: false,
    localSource: false,
  },
  sizes: [] as SizeOptionForm[],
  addOns: [] as AddOnOptionForm[],
  customizations: [] as CustomizationGroupForm[],
  categoryId: "" as string | number,
  catalogType: "menu_item" as "menu_item" | "product",
  imageUrl: "",
  imageId: "",
  imageVariants: null as ImageVariants | null,
  isFeatured: false,
  isAvailable: true,
  sortOrder: 0,
  inventoryCount: null as NumericFormValue,
  minInventoryAlert: 5 as NumericFormValue,
  // The version this form was populated from; sent back on save so a
  // concurrent edit is refused instead of silently overwritten (#85).
  updatedAt: undefined as number | undefined,
});

type MenuItemFormState = typeof menuItemForm.value;

// Set when the API refuses a save because someone else changed the item first.
// `removed` is the terminal case: the other editor deleted it, so there is
// nothing to merge into and the only move left is to close.
const menuItemConflict = ref<{
  id: number;
  name: string;
  removed?: boolean;
} | null>(null);

/**
 * The values the open form was populated from.
 *
 * Without it a conflict can only be resolved by throwing the owner's work away,
 * because "what did *I* change?" is unanswerable from the current form alone —
 * every field looks different from the newly fetched row, whether the owner
 * touched it or the other editor did.
 */
const menuItemBaseline = ref<MenuItemFormState | null>(null);

// Outcome of the last merge, so the owner can see what was kept and what moved.
const menuItemMergeSummary = ref<{
  kept: string[];
  applied: string[];
  overridden: string[];
} | null>(null);

/**
 * Fields the merge reasons about, grouped by what has to move together.
 *
 * Anything not listed (catalogType, updatedAt) always takes the freshly fetched
 * value: the form does not edit it, so the owner can have no pending change to
 * preserve.
 */
const MENU_ITEM_MERGE_FIELDS = [
  { keys: ["name"], label: "menu.form.itemName" },
  { keys: ["nameEn"], label: "menu.form.nameEn" },
  { keys: ["description"], label: "menu.form.description" },
  { keys: ["price"], label: "menu.form.price" },
  { keys: ["originalPrice"], label: "menu.form.originalPrice" },
  { keys: ["costPrice"], label: "menu.form.costPrice" },
  { keys: ["ingredients"], label: "menu.form.ingredients" },
  { keys: ["spiceLevel"], label: "menu.form.spiceLevel" },
  { keys: ["preparationTime"], label: "menu.form.preparationTime" },
  { keys: ["calories"], label: "menu.form.calories" },
  { keys: ["tagsText"], label: "menu.form.tags" },
  { keys: ["keywords"], label: "menu.form.keywords" },
  { keys: ["allergensText"], label: "menu.form.allergens" },
  { keys: ["dietaryInfo"], label: "menu.form.dietaryInfo" },
  {
    keys: ["sizes", "addOns", "customizations"],
    label: "menu.form.options",
  },
  { keys: ["categoryId"], label: "menu.form.category" },
  // The three image fields are one decision. Keeping a locally chosen imageUrl
  // while adopting someone else's imageId would pair a URL with the wrong
  // stored asset, which is worse than either version on its own.
  { keys: ["imageUrl", "imageId", "imageVariants"], label: "menu.form.image" },
  { keys: ["isFeatured"], label: "menu.form.featuredItem" },
  { keys: ["isAvailable"], label: "menu.form.isAvailable" },
  { keys: ["sortOrder"], label: "menu.form.sortOrder" },
  {
    keys: ["inventoryCount", "minInventoryAlert"],
    label: "menu.form.inventory",
  },
] as const satisfies ReadonlyArray<{
  keys: ReadonlyArray<keyof MenuItemFormState>;
  label: string;
}>;

/** Structural equality — imageVariants is an object, so `===` would always differ. */
const isSameFieldValue = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const asArray = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value
        .filter((item) => item && typeof item === "object")
        .map((item) => item as Record<string, unknown>)
    : [];

const asNumber = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const asBoolean = (value: unknown, fallback = false): boolean =>
  typeof value === "boolean" ? value : fallback;

/** Absent caps stay blank in the form and are omitted from the payload again. */
const asOptionalCount = (value: unknown): NumericFormValue =>
  typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : "";

const optionId = (prefix: string, index: number, current?: unknown): string =>
  typeof current === "string" && current.trim()
    ? current
    : `${prefix}-${index + 1}`;

const nextOptionId = (prefix: string, rows: Array<{ id: string }>): string => {
  const used = new Set(rows.map((row) => row.id));
  let index = 0;
  while (used.has(optionId(prefix, index))) index++;
  return optionId(prefix, index);
};

const normalizeOptionsForForm = (
  options: unknown,
): {
  sizes: SizeOptionForm[];
  addOns: AddOnOptionForm[];
  customizations: CustomizationGroupForm[];
} => {
  const record = asRecord(options);
  return {
    sizes: asArray(record.sizes).map((size, index) => ({
      id: optionId("size", index, size.id),
      name: typeof size.name === "string" ? size.name : "",
      priceAdjustment: asNumber(size.priceAdjustment),
      isDefault: asBoolean(size.isDefault),
    })),
    addOns: asArray(record.addOns).map((addOn, index) => ({
      id: optionId("addon", index, addOn.id),
      name: typeof addOn.name === "string" ? addOn.name : "",
      price: asNumber(addOn.price),
      maxQuantity: asOptionalCount(addOn.maxQuantity),
      available: asBoolean(addOn.available, true),
    })),
    customizations: asArray(record.customizations).map((group, groupIndex) => ({
      id: optionId("group", groupIndex, group.id),
      name: typeof group.name === "string" ? group.name : "",
      type: group.type === "multiple" ? "multiple" : "single",
      required: asBoolean(group.required),
      maxSelections: asOptionalCount(group.maxSelections),
      choices: asArray(group.choices).map((choice, choiceIndex) => ({
        id: optionId("choice", choiceIndex, choice.id),
        name: typeof choice.name === "string" ? choice.name : "",
        priceAdjustment: asNumber(choice.priceAdjustment),
        isDefault: asBoolean(choice.isDefault),
      })),
    })),
  };
};

const buildMenuItemForm = (item: MenuItemData): MenuItemFormState => ({
  name: item.name,
  nameEn: item.nameEn ?? "",
  description: item.description ?? "",
  price: item.price,
  // A cleared field comes back as null, but the form uses undefined for "empty"
  // — one representation, so the baseline/merge diff cannot report a spurious
  // change and the number inputs stay blank rather than rendering a null.
  originalPrice: item.originalPrice ?? undefined,
  costPrice: item.costPrice ?? undefined,
  ingredients: item.ingredients ?? "",
  spiceLevel: item.spiceLevel ?? 0,
  preparationTime: item.preparationTime ?? 15,
  calories: item.calories ?? undefined,
  tagsText: item.tags?.join(", ") ?? "",
  keywords: item.keywords ?? "",
  allergensText: item.allergens?.join(", ") ?? "",
  dietaryInfo: {
    vegetarian: !!item.dietaryInfo?.vegetarian,
    vegan: !!item.dietaryInfo?.vegan,
    halal: !!item.dietaryInfo?.halal,
    glutenFree: !!item.dietaryInfo?.glutenFree,
    dairyFree: !!item.dietaryInfo?.dairyFree,
    nutFree: !!item.dietaryInfo?.nutFree,
    seafoodFree: !!item.dietaryInfo?.seafoodFree,
    organic: !!item.dietaryInfo?.organic,
    localSource: !!item.dietaryInfo?.localSource,
  },
  ...normalizeOptionsForForm(item.options),
  categoryId: item.categoryId,
  catalogType: item.catalogType ?? "menu_item",
  imageUrl: item.imageUrl ?? "",
  imageId: item.imageId ?? "",
  imageVariants: item.imageVariants ?? null,
  isFeatured: item.isFeatured,
  isAvailable: item.isAvailable,
  sortOrder: item.sortOrder,
  inventoryCount: item.inventoryCount ?? null,
  minInventoryAlert: item.minInventoryAlert ?? "",
  updatedAt: item.updatedAt,
});
const optionsError = ref("");
const optionsErrorBox = ref<HTMLElement>();
const conflictBox = ref<HTMLElement>();
const dietaryFields = [
  { key: "vegetarian", label: "menu.form.vegetarian" },
  { key: "vegan", label: "menu.form.vegan" },
  { key: "halal", label: "menu.form.halal" },
  { key: "glutenFree", label: "menu.form.glutenFree" },
  { key: "dairyFree", label: "menu.form.dairyFree" },
  { key: "nutFree", label: "menu.form.nutFree" },
  { key: "seafoodFree", label: "menu.form.seafoodFree" },
  { key: "organic", label: "menu.form.organic" },
  { key: "localSource", label: "menu.form.localSource" },
] as const;

// ── Computed ──
const currentCategoryName = computed(() => {
  if (selectedCategoryId.value === null)
    return t("menu.categoryPanel.allItems");
  return getCategoryName(selectedCategoryId.value);
});

const statusFilters = computed(() => [
  { value: "all" as const, label: t("menu.itemsHeader.filterAll") },
  { value: "available" as const, label: t("menu.available") },
  {
    value: "unavailable" as const,
    label: t("menu.soldOut"),
    count: filteredItemsByCategory.value.filter((item) => !isOrderable(item))
      .length,
  },
]);

const menuUnknown = computed(
  () => !menuItems.value.length && (isLoading.value || loadFailed.value),
);
const filteredItems = computed(() => {
  let items = filteredItemsByCategory.value;

  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase();
    items = items.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.nameEn?.toLowerCase().includes(query) ||
        item.description?.toLowerCase().includes(query),
    );
  }

  if (statusFilter.value !== "all") {
    const wanted = statusFilter.value === "available";
    items = items.filter((item) => isOrderable(item) === wanted);
  }

  return [...items].sort((a, b) => a.sortOrder - b.sortOrder);
});

const hasFilters = computed(
  () => !!searchQuery.value || statusFilter.value !== "all",
);
const clearFilters = () => {
  searchQuery.value = "";
  statusFilter.value = "all";
};

/** Settles when every availability switch tapped so far has been answered. */
let togglesSettled: Promise<unknown> = Promise.resolve();
const toggleStatus = (item: MenuItemData) => {
  const work = runToggle(item);
  togglesSettled = Promise.allSettled([togglesSettled, work]);
  return work;
};
const runToggle = async (item: MenuItemData) => {
  // The grid hands out copies, so read the list itself before and after.
  const current = () => menuItems.value.find((row) => row.id === item.id);
  const before = current()?.isAvailable;
  // False: an earlier tap's call is still sending, and will report.
  if ((await toggleMenuItemStatus(item)) === false) return;
  syncFormAfterToggle(item.id);
  const after = current();
  if (after && after.isAvailable !== before) {
    toast.success(
      t(after.isAvailable ? "menu.toast.backInStock" : "menu.toast.soldOut", {
        name: after.name,
      }),
    );
  }
};

/**
 * The owner's own switch moved the row's version under an open form. Take it,
 * or their next save is refused as someone else's edit. Anything else that
 * differs is a real concurrent change and is left for the 409 merge.
 */
const syncFormAfterToggle = (itemId: number) => {
  const baseline = menuItemBaseline.value;
  const row = menuItems.value.find((item) => item.id === itemId);
  if (editingMenuItem.value?.id !== itemId || !baseline || !row) return;
  const fresh = buildMenuItemForm(row);
  const own = ["isAvailable", "updatedAt"];
  const changedElsewhere = (
    Object.keys(fresh) as (keyof MenuItemFormState)[]
  ).some(
    (key) => !own.includes(key) && !isSameFieldValue(fresh[key], baseline[key]),
  );
  if (changedElsewhere) return;
  const form = menuItemForm.value;
  if (form.isAvailable === baseline.isAvailable) {
    form.isAvailable = fresh.isAvailable;
  }
  const version = {
    isAvailable: fresh.isAvailable,
    updatedAt: fresh.updatedAt,
  };
  form.updatedAt = fresh.updatedAt;
  Object.assign(baseline, version);
  formSnapshot.value = JSON.stringify({
    ...JSON.parse(formSnapshot.value),
    ...version,
  });
};

const isMarketProductGapContext = computed(
  () => route.query.source === "market-gap" && route.query.gap === "products",
);
const marketGapName = computed(() => firstQueryString(route.query.marketName));
// The market "missing products" link lands here to bulk-add, so open it there.
const showBulkImport = ref(isMarketProductGapContext.value);
const marketGapSlug = computed(() => firstQueryString(route.query.marketSlug));
const marketGapAreaCity = computed(() =>
  firstQueryString(route.query.areaCity),
);
const marketGapAreaDistrict = computed(() =>
  firstQueryString(route.query.areaDistrict),
);
const showMarketProductGapNextStep = computed(
  () => isMarketProductGapContext.value && hasCompletedMarketProductGap.value,
);
const currentImagePreview = computed(
  () =>
    menuItemForm.value.imageVariants?.thumbnail ||
    menuItemForm.value.imageUrl ||
    "",
);
const menuItemImportPreview = computed(() => {
  if (!menuItemImportText.value.trim()) {
    return { items: [], lines: [], errors: [], rows: [] };
  }

  return parseMenuItemImport(
    menuItemImportText.value,
    categories.value,
    currencyCode.value,
    selectedCategoryId.value,
  );
});
const duplicateItemName = computed(() => {
  const name = menuItemForm.value.name.trim().toLowerCase();
  return (
    name &&
    menuItems.value.some(
      (item) =>
        item.id !== editingMenuItem.value?.id &&
        item.name.trim().toLowerCase() === name,
    )
  );
});
const menuItemNames = computed(
  () => new Set(menuItems.value.map((item) => item.name.trim())),
);
const menuItemImportSkippedCount = computed(
  () =>
    menuItemImportPreview.value.rows.length -
    menuItemImportPreview.value.items.length,
);

// ── Category Panel Handlers ──
const startAddCategory = () => {
  editingCategory.value = null;
  showCategoryEditForm.value = true;
};

const startEditCategory = (category: CategoryData) => {
  editingCategory.value = category;
  showCategoryEditForm.value = true;
};

const isSavingCategory = ref(false);

const handleSaveCategory = async (
  form: {
    name: string;
    nameEn: string;
    description: string;
    sortOrder: number;
    isVisible: boolean;
  },
  editingId?: number,
) => {
  if (isSavingCategory.value) return;
  isSavingCategory.value = true;
  try {
    const saved = await saveCategory(form, editingId);
    if (saved) {
      if (showMenuItemModal.value && !editingId && saved.id) {
        menuItemForm.value.categoryId = saved.id;
      }
      showCategoryEditForm.value = false;
      editingCategory.value = null;
    }
  } finally {
    isSavingCategory.value = false;
  }
};

const cancelCategoryEdit = () => {
  showCategoryEditForm.value = false;
  editingCategory.value = null;
};

// ── Delete ──
const confirmDelete = async (
  message: string,
  action: () => Promise<unknown>,
) => {
  if (
    await confirm({
      type: "danger",
      title: t("common.delete"),
      message,
      confirmLabel: t("common.delete"),
    })
  ) {
    await action();
  }
};

// Deleting a category takes its dishes along, so it waits for the server.
const deletingCategoryId = ref<number | null>(null);
const handleDeleteCategory = (category: CategoryData) =>
  confirmDelete(
    t("menu.confirms.deleteCategory", { name: category.name }),
    async () => {
      if (deletingCategoryId.value !== null) return;
      deletingCategoryId.value = category.id;
      try {
        await deleteCategory(category.id);
      } finally {
        deletingCategoryId.value = null;
      }
    },
  );

// ── Menu Item Handlers ──
/**
 * Shared option groups for this item.
 *
 * Which editor an item gets is decided by the same rule the assembler uses:
 * an item with link rows is on shared groups, an item with none is still on
 * its JSON options. There is no flag to keep in sync, and no way for the two
 * to disagree.
 */
const {
  groups: optionGroupLibrary,
  fetchGroups: fetchOptionGroupLibrary,
  fetchItemGroups,
  saveItemGroups,
} = useOptionGroups();
const itemOptionGroups = ref<MenuItemOptionGroupLink[]>([]);
const usesSharedOptionGroups = ref(false);
/** Until the links arrive, a switch to shared groups would be overwritten. */
const loadingItemGroups = ref(false);

/** What the open form held when nothing had been typed yet. */
const formSnapshot = ref("");
const linksSnapshot = ref("");
const isFormDirty = () =>
  JSON.stringify(menuItemForm.value) !== formSnapshot.value ||
  JSON.stringify(itemOptionGroups.value) !== linksSnapshot.value;
/** A copy that shares nothing with the form, which is edited in place. */
const copyForm = (form: MenuItemFormState): MenuItemFormState =>
  JSON.parse(JSON.stringify(form));

const switchToSharedOptionGroups = () => {
  usesSharedOptionGroups.value = true;
};

const itemNameInput = ref<HTMLInputElement>();
const openAddItemModal = (
  categoryId: number | string = selectedCategoryId.value ?? "",
) => {
  itemGroupsRequest++;
  editingMenuItem.value = null;
  menuItemConflict.value = null;
  menuItemForm.value = {
    name: "",
    nameEn: "",
    description: "",
    price: 0,
    originalPrice: undefined,
    costPrice: undefined,
    ingredients: "",
    spiceLevel: 0,
    preparationTime: 15,
    calories: undefined,
    tagsText: "",
    keywords: "",
    allergensText: "",
    dietaryInfo: {
      vegetarian: false,
      vegan: false,
      halal: false,
      glutenFree: false,
      dairyFree: false,
      nutFree: false,
      seafoodFree: false,
      organic: false,
      localSource: false,
    },
    sizes: [],
    addOns: [],
    customizations: [],
    categoryId,
    catalogType: "menu_item",
    imageUrl: "",
    imageId: "",
    imageVariants: null,
    isFeatured: false,
    isAvailable: true,
    sortOrder: 0,
    inventoryCount: null,
    minInventoryAlert: 5,
    updatedAt: undefined,
  };
  menuItemMergeSummary.value = null;
  previousImageId.value = null;
  optionSourceId.value = "";
  optionsError.value = "";
  itemOptionGroups.value = [];
  usesSharedOptionGroups.value = false;
  formSnapshot.value = JSON.stringify(menuItemForm.value);
  linksSnapshot.value = "[]";
  resetImageUpload();
  showMenuItemModal.value = true;
};

// Bumped whenever the form changes dish, so a late reply cannot land on another.
let itemGroupsRequest = 0;
const loadItemOptionGroups = async (menuItemId: number) => {
  const request = ++itemGroupsRequest;
  const [links] = await Promise.all([
    fetchItemGroups(menuItemId),
    fetchOptionGroupLibrary(),
  ]);
  if (request !== itemGroupsRequest) return;
  loadingItemGroups.value = false;
  itemOptionGroups.value = links;
  linksSnapshot.value = JSON.stringify(links);
  // An empty list means this item never moved off its JSON options, so it
  // keeps the inline editor until the owner chooses to switch.
  usesSharedOptionGroups.value = links.length > 0;
};

const editMenuItem = (item: MenuItemData) => {
  editingMenuItem.value = item;
  menuItemConflict.value = null;
  menuItemMergeSummary.value = null;
  previousImageId.value = item.imageId ?? null;
  optionSourceId.value = "";
  optionsError.value = "";
  itemOptionGroups.value = [];
  linksSnapshot.value = "[]";
  usesSharedOptionGroups.value = false;
  loadingItemGroups.value = true;
  void loadItemOptionGroups(item.id);
  menuItemForm.value = buildMenuItemForm(item);
  menuItemBaseline.value = copyForm(menuItemForm.value);
  formSnapshot.value = JSON.stringify(menuItemForm.value);
  resetImageUpload();
  showMenuItemModal.value = true;
};

const closeMenuItemModal = () => {
  showMenuItemModal.value = false;
  editingMenuItem.value = null;
  menuItemConflict.value = null;
  menuItemMergeSummary.value = null;
  menuItemBaseline.value = null;
  previousImageId.value = null;
  resetImageUpload();
};

/**
 * Reload the item the save was refused on, merging field by field.
 *
 * Blanket "keep mine" is the overwrite the 409 exists to prevent, but blanket
 * "take theirs" throws away work the owner may have spent minutes on. Comparing
 * both sides against the baseline the form was opened with separates the two:
 * a field the owner never touched can safely adopt the other editor's value,
 * and only a field both of them changed is a genuine collision. Those keep the
 * owner's value — they are looking at it — and are named explicitly so the
 * choice is theirs to undo before saving again.
 */
const reloadConflictedMenuItem = async () => {
  const conflicted = menuItemConflict.value;
  menuItemConflict.value = null;
  if (!conflicted) return;

  await fetchMenu();
  const fresh = menuItems.value.find((item) => item.id === conflicted.id);
  if (!fresh) {
    // Deleted while the form was open. Say so in place rather than closing the
    // modal from under the owner, which reads as the save having worked.
    menuItemConflict.value = { ...conflicted, removed: true };
    return;
  }

  const baseline = menuItemBaseline.value;
  const freshForm = buildMenuItemForm(fresh);

  // No baseline means nothing to reason about — take the fresh row wholesale.
  if (!baseline) {
    editMenuItem(fresh);
    return;
  }

  const mine = menuItemForm.value;
  const merged: MenuItemFormState = { ...freshForm };
  const kept: string[] = [];
  const applied: string[] = [];
  const overridden: string[] = [];

  for (const group of MENU_ITEM_MERGE_FIELDS) {
    const iChanged = group.keys.some(
      (key) => !isSameFieldValue(mine[key], baseline[key]),
    );
    const theyChanged = group.keys.some(
      (key) => !isSameFieldValue(freshForm[key], baseline[key]),
    );

    if (iChanged) {
      for (const key of group.keys) {
        // Same object shape on both sides, so the widening cast is safe.
        (merged as Record<string, unknown>)[key] = mine[key];
      }
      (theyChanged ? overridden : kept).push(t(group.label));
    } else if (theyChanged) {
      applied.push(t(group.label));
    }
  }

  editingMenuItem.value = fresh;
  previousImageId.value = fresh.imageId ?? null;
  // The whole point of the reload: save again against the version we just read.
  menuItemForm.value = { ...merged, updatedAt: freshForm.updatedAt };
  menuItemBaseline.value = copyForm(freshForm);
  formSnapshot.value = JSON.stringify(freshForm);
  menuItemMergeSummary.value = { kept, applied, overridden };
  resetImageUpload();
};

const mayDiscard = useDiscardGuard();
const requestCloseMenuItemModal = async () => {
  if (isSavingMenuItem.value) return;
  if (await mayDiscard(isFormDirty())) closeMenuItemModal();
};

const handleImageFileSelected = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  const uploaded = await uploadImage(file, {
    restaurantId: restaurantId.value,
  });
  if (uploaded) {
    menuItemForm.value.imageUrl = uploaded.imageUrl;
    menuItemForm.value.imageId = uploaded.imageId;
    menuItemForm.value.imageVariants = uploaded.imageVariants;
  }
  input.value = "";
};

const addSizeOption = () => {
  menuItemForm.value.sizes.push({
    id: nextOptionId("size", menuItemForm.value.sizes),
    name: "",
    priceAdjustment: 0,
    isDefault: menuItemForm.value.sizes.length === 0,
  });
};

const removeSizeOption = (index: number) => {
  menuItemForm.value.sizes.splice(index, 1);
};

const addAddOnOption = () => {
  menuItemForm.value.addOns.push({
    id: nextOptionId("addon", menuItemForm.value.addOns),
    name: "",
    price: 0,
    maxQuantity: "",
    available: true,
  });
};

const removeAddOnOption = (index: number) => {
  menuItemForm.value.addOns.splice(index, 1);
};

const addCustomizationChoice = (groupIndex: number) => {
  const group = menuItemForm.value.customizations[groupIndex];
  if (!group) return;
  group.choices.push({
    id: nextOptionId("choice", group.choices),
    name: "",
    priceAdjustment: 0,
    isDefault: group.choices.length === 0,
  });
};

const removeCustomizationChoice = (groupIndex: number, choiceIndex: number) => {
  const group = menuItemForm.value.customizations[groupIndex];
  if (!group) return;
  group.choices.splice(choiceIndex, 1);
};

const addCustomizationGroup = () => {
  menuItemForm.value.customizations.push({
    id: nextOptionId("group", menuItemForm.value.customizations),
    name: "",
    type: "single",
    required: false,
    maxSelections: "",
    choices: [
      {
        id: "choice-1",
        name: "",
        priceAdjustment: 0,
        isDefault: true,
      },
    ],
  });
};

const removeCustomizationGroup = (index: number) => {
  menuItemForm.value.customizations.splice(index, 1);
};

// Array order is the order the customer sees — `options` is stored as JSON and
// read back whole, so moving a row is the whole feature.
const moveInList = <T,>(list: T[], index: number, delta: number) => {
  const target = index + delta;
  if (target < 0 || target >= list.length) return;
  const [row] = list.splice(index, 1);
  list.splice(target, 0, row);
};

const moveSizeOption = (index: number, delta: number) =>
  moveInList(menuItemForm.value.sizes, index, delta);

const moveAddOnOption = (index: number, delta: number) =>
  moveInList(menuItemForm.value.addOns, index, delta);

const moveCustomizationGroup = (index: number, delta: number) =>
  moveInList(menuItemForm.value.customizations, index, delta);

const moveCustomizationChoice = (
  groupIndex: number,
  choiceIndex: number,
  delta: number,
) => {
  const group = menuItemForm.value.customizations[groupIndex];
  if (!group) return;
  moveInList(group.choices, choiceIndex, delta);
};

// Copying options from a sibling item. Every drink needs the same 甜度/冰塊, and
// building each one by hand is where owners give up. This copies the rows into
// the form so they stay editable per item — the two items do not become linked.
const optionSourceId = ref<number | "">("");

const itemHasOptions = (item: MenuItemData): boolean => {
  const { sizes, addOns, customizations } = normalizeOptionsForForm(
    item.options,
  );
  return sizes.length > 0 || addOns.length > 0 || customizations.length > 0;
};

const optionSourceItems = computed(() =>
  menuItems.value.filter(
    (item) => item.id !== editingMenuItem.value?.id && itemHasOptions(item),
  ),
);

const applyOptionsFromSource = () => {
  const source = menuItems.value.find(
    (item) => item.id === optionSourceId.value,
  );
  if (!source) return;
  optionsError.value = "";
  const copied = normalizeOptionsForForm(source.options);
  menuItemForm.value.sizes = copied.sizes;
  menuItemForm.value.addOns = copied.addOns;
  menuItemForm.value.customizations = copied.customizations;
};

const numericOrZero = (value: NumericFormValue): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

const positiveCount = (value: NumericFormValue): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : undefined;

const nullableInteger = (value: NumericFormValue): number | null => {
  if (value === "" || value === null || value === undefined) return null;
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
};

const hasIncompleteOptionRows = (): boolean =>
  menuItemForm.value.sizes.some((size) => !size.name.trim()) ||
  menuItemForm.value.addOns.some((addOn) => !addOn.name.trim()) ||
  menuItemForm.value.customizations.some(
    (group) =>
      !group.name.trim() ||
      group.choices.length === 0 ||
      group.choices.some((choice) => !choice.name.trim()),
  );

const buildStructuredOptions = (): Record<string, unknown> | null => {
  const sizes = menuItemForm.value.sizes
    .filter((size) => size.name.trim())
    .map((size, index) => ({
      id: size.id || optionId("size", index),
      name: size.name.trim(),
      priceAdjustment: numericOrZero(size.priceAdjustment),
      isDefault: size.isDefault,
    }));

  const addOns = menuItemForm.value.addOns
    .filter((addOn) => addOn.name.trim())
    .map((addOn, index) => ({
      id: addOn.id || optionId("addon", index),
      name: addOn.name.trim(),
      price: numericOrZero(addOn.price),
      // Strict schema: a positive integer or the key must be absent entirely.
      ...(positiveCount(addOn.maxQuantity) !== undefined
        ? { maxQuantity: positiveCount(addOn.maxQuantity) }
        : {}),
      available: addOn.available,
    }));

  const customizations = menuItemForm.value.customizations
    .map((group, groupIndex) => {
      const choices = group.choices
        .filter((choice) => choice.name.trim())
        .map((choice, choiceIndex) => ({
          id: choice.id || optionId("choice", choiceIndex),
          name: choice.name.trim(),
          priceAdjustment: numericOrZero(choice.priceAdjustment),
          isDefault: choice.isDefault,
        }));
      // A cap on a single-choice group would contradict itself, and the field
      // is hidden for that type, so a leftover value never reaches the API.
      const maxSelections =
        group.type === "multiple"
          ? positiveCount(group.maxSelections)
          : undefined;
      return {
        id: group.id || optionId("group", groupIndex),
        name: group.name.trim(),
        type: group.type,
        required: group.required,
        ...(maxSelections !== undefined ? { maxSelections } : {}),
        choices,
      };
    })
    .filter((group) => group.name && group.choices.length > 0);

  const options: Record<string, unknown> = {};
  if (sizes.length) options.sizes = sizes;
  if (customizations.length) options.customizations = customizations;
  if (addOns.length) options.addOns = addOns;
  return Object.keys(options).length ? options : null;
};

const isSavingMenuItem = ref(false);

// Guards the whole submit (item write + option-group links) against a second tap.
const handleSaveMenuItem = async (event: Event) => {
  if (isSavingMenuItem.value) return;
  isSavingMenuItem.value = true;
  try {
    const button = (event as SubmitEvent).submitter;
    // A switch still on its way is about to move this dish's version.
    await togglesSettled;
    await submitMenuItem(
      button instanceof HTMLButtonElement && button.value === "next",
    );
  } finally {
    isSavingMenuItem.value = false;
  }
};

const submitMenuItem = async (addNext: boolean) => {
  optionsError.value = "";
  // buildStructuredOptions() drops rows it cannot turn into valid options, so
  // a half-filled row would vanish on save while the modal reported success —
  // the same silent-drop failure the strict `options` schema exists to prevent.
  // Refuse instead, and name what is missing.
  if (!usesSharedOptionGroups.value && hasIncompleteOptionRows()) {
    optionsError.value = t("menu.form.optionsIncomplete");
    await nextTick();
    optionsErrorBox.value?.scrollIntoView?.({ block: "center" });
    return;
  }
  // In shared mode the JSON column is not what the menu reads, and leaving
  // it untouched keeps the old setup recoverable if the owner switches back.
  const options = usesSharedOptionGroups.value
    ? undefined
    : buildStructuredOptions();
  const oldImageId = previousImageId.value;
  const nextImageId = menuItemForm.value.imageId || null;
  const editingItem = editingMenuItem.value;
  menuItemConflict.value = null;
  // Links are a separate resource, written after the item, and only if changed.
  const savesLinks =
    usesSharedOptionGroups.value &&
    !!editingItem &&
    JSON.stringify(itemOptionGroups.value) !== linksSnapshot.value;
  const outcome = await saveMenuItem(
    {
      name: menuItemForm.value.name,
      nameEn: menuItemForm.value.nameEn || null,
      description: menuItemForm.value.description || null,
      price: Number(menuItemForm.value.price),
      originalPrice: menuItemForm.value.originalPrice || null,
      // 0 is a real cost; only a blank field ("" from v-model.number) is unset.
      costPrice:
        typeof menuItemForm.value.costPrice === "number"
          ? menuItemForm.value.costPrice
          : null,
      ingredients: menuItemForm.value.ingredients || null,
      spiceLevel: Number(menuItemForm.value.spiceLevel),
      preparationTime: menuItemForm.value.preparationTime
        ? Number(menuItemForm.value.preparationTime)
        : undefined,
      calories: menuItemForm.value.calories || null,
      dietaryInfo: Object.fromEntries(
        Object.entries(menuItemForm.value.dietaryInfo).filter(
          ([, value]) => value,
        ),
      ),
      allergens: menuItemForm.value.allergensText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      tags: menuItemForm.value.tagsText
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
      keywords: menuItemForm.value.keywords || null,
      options,
      categoryId: Number(menuItemForm.value.categoryId),
      catalogType: menuItemForm.value.catalogType,
      imageUrl: menuItemForm.value.imageUrl || null,
      imageId: nextImageId,
      imageVariants: menuItemForm.value.imageVariants,
      isFeatured: menuItemForm.value.isFeatured,
      isAvailable: menuItemForm.value.isAvailable,
      sortOrder: menuItemForm.value.sortOrder,
      inventoryCount: nullableInteger(menuItemForm.value.inventoryCount),
      minInventoryAlert: nullableInteger(menuItemForm.value.minInventoryAlert),
      updatedAt: menuItemForm.value.updatedAt,
    },
    editingItem?.id,
    ...(savesLinks ? ([{ quiet: true }] as const) : []),
  );
  // Checked before the generic failure branch: "conflict" is truthy and needs
  // its own remedy, not the silent return a plain failure gets.
  if (outcome === "conflict" && editingItem) {
    menuItemConflict.value = {
      id: editingItem.id,
      name: menuItemForm.value.name || editingItem.name,
    };
    await nextTick();
    conflictBox.value?.scrollIntoView?.({ block: "nearest" });
    return;
  }
  if (outcome !== "saved") {
    return;
  }
  deletePreviousImageIfChanged(oldImageId, nextImageId);
  previousImageId.value = nextImageId;
  // A new item has no id to attach links to yet.
  if (savesLinks && editingItem) {
    const linksSaved = await saveItemGroups(
      editingItem.id,
      itemOptionGroups.value,
    );
    if (!linksSaved) {
      // The item did save: a retry has to carry its new version.
      const saved = menuItems.value.find((row) => row.id === editingItem.id);
      if (saved) {
        editingMenuItem.value = saved;
        menuItemForm.value.updatedAt = saved.updatedAt;
      }
      menuItemBaseline.value = copyForm(menuItemForm.value);
      formSnapshot.value = JSON.stringify(menuItemForm.value);
      return;
    }
    toast.success(t("menu.toast.itemUpdated"));
  }
  if (isMarketProductGapContext.value) {
    hasCompletedMarketProductGap.value = true;
  }
  if (addNext && !editingItem) {
    openAddItemModal(menuItemForm.value.categoryId);
    await nextTick();
    itemNameInput.value?.focus();
  } else {
    closeMenuItemModal();
  }
};

function deletePreviousImageIfChanged(
  oldImageId: string | null,
  nextImageId: string | null,
) {
  if (!oldImageId || oldImageId === nextImageId) {
    return;
  }

  const imageApiUrl = import.meta.env.VITE_IMAGE_API_URL;
  const token = getAuthToken();
  if (!imageApiUrl || !token) {
    console.warn("Skipping previous image delete: missing image API config");
    return;
  }

  fetch(`${imageApiUrl}/images/${oldImageId}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  }).catch((error) => {
    console.warn("Failed to delete previous menu item image:", error);
  });
}

const loadMenuItemImportExample = () => {
  menuItemImportError.value = "";
  menuItemImportResult.value = null;
  menuItemImportText.value = buildMenuItemImportTemplate(
    (
      categories.value.find(
        (category) => category.id === selectedCategoryId.value,
      ) ?? categories.value[0]
    )?.name,
    marketGapName.value,
  );
};

function firstQueryString(value: unknown) {
  if (Array.isArray(value)) {
    return value.find((item) => typeof item === "string") ?? "";
  }
  return typeof value === "string" ? value : "";
}

function returnToMarketReadiness() {
  router.push({
    name: "PlatformMarkets",
    query: {
      ...(marketGapSlug.value ? { marketSlug: marketGapSlug.value } : {}),
      ...(marketGapAreaCity.value ? { areaCity: marketGapAreaCity.value } : {}),
      ...(marketGapAreaDistrict.value
        ? { areaDistrict: marketGapAreaDistrict.value }
        : {}),
    },
  });
}

const importMenuItemsFromCsv = async () => {
  const parsed = menuItemImportPreview.value;
  if (!parsed.items.length) {
    menuItemImportError.value =
      parsed.errors[0] ?? t("menu.errors.importInvalid");
    return;
  }

  isImportingMenuItems.value = true;
  menuItemImportError.value = "";
  menuItemImportResult.value = null;
  try {
    await importMenuItems(parsed.items, parsed.lines);
    menuItemImportResult.value = parsed.items.length;
    hasCompletedMarketProductGap.value = true;
    // Leave only the skipped rows, so fixing and resubmitting cannot duplicate.
    menuItemImportText.value = buildMenuItemImportRetryText(parsed.rows);
  } catch (error) {
    // importMenuItems already localises the reason (including the failing row)
    // and puts it on the Error it rethrows; nothing was written, so the owner
    // can fix that row and resubmit the same CSV without duplicating anything.
    menuItemImportError.value =
      error instanceof Error && error.message
        ? error.message
        : t("menu.errors.importFailed");
  } finally {
    isImportingMenuItems.value = false;
  }
};

const uploadImageMenuSources = async (files: File[]) => {
  imageMenuUploadError.value = "";
  for (const file of files) {
    const uploaded = await uploadImage(file, {
      restaurantId: restaurantId.value,
    });
    if (!uploaded) {
      imageMenuUploadError.value =
        imageUploadError.value || t("menu.upload.failed");
      return;
    }
    imageMenuSourceImages.value.push(uploaded.imageUrl);
  }
};

const publishImageAssistedMenu = async (payload: {
  categories: ImageMenuCategoryDraft[];
  items: Parameters<typeof validateImageAssistedMenuItems>[0];
}) => {
  imageMenuPublishError.value = "";
  imageMenuErrors.value = {};
  imageMenuCategoryErrors.value = {};

  const categoryErrors = validateImageAssistedMenuCategories(
    payload.categories,
  );
  if (Object.keys(categoryErrors).length) {
    imageMenuCategoryErrors.value = categoryErrors;
    imageMenuPublishError.value = t("menu.imageImport.fixFields");
    return;
  }

  const categoryIds = new Map<string, number>(
    categories.value.map((category) => [
      `existing-${category.id}`,
      category.id,
    ]),
  );
  imageMenuCreatedCategoryIds.forEach((id, key) => categoryIds.set(key, id));
  payload.categories.forEach((category, index) => {
    if (!categoryIds.has(category.key)) {
      categoryIds.set(category.key, -(index + 1));
    }
  });
  const beforeCreate = validateImageAssistedMenuItems(
    payload.items,
    categoryIds,
    currencyCode.value,
  );
  if (Object.keys(beforeCreate.errors).length) {
    imageMenuErrors.value = beforeCreate.errors;
    imageMenuPublishError.value = t("menu.imageImport.fixFields");
    return;
  }

  isPublishingImageMenu.value = true;
  try {
    const categoriesToCreate = payload.categories.filter(
      (category) => !imageMenuCreatedCategoryIds.has(category.key),
    );
    const createdCategoryIds = categoriesToCreate.length
      ? await createImageAssistedCategories(
          categoriesToCreate,
          imageMenuCreatedCategoryIds,
        )
      : imageMenuCreatedCategoryIds;
    createdCategoryIds.forEach((id, key) => categoryIds.set(key, id));
    const ready = validateImageAssistedMenuItems(
      payload.items,
      categoryIds,
      currencyCode.value,
    );
    await importMenuItems(ready.items);
    // Published: empty the drafts, or a second click imports them again.
    imageImportRound.value++;
    imageMenuSourceImages.value = [];
    imageMenuCreatedCategoryIds.clear();
    await fetchMenu();
    imageMenuPublishError.value = "";
    imageMenuErrors.value = {};
  } catch (error) {
    imageMenuPublishError.value =
      error instanceof Error && error.message
        ? t("menu.imageImport.publishFailed", { message: error.message })
        : t("menu.imageImport.publishFailed");
  } finally {
    isPublishingImageMenu.value = false;
  }
};

const describeDeletedItem = (item: {
  id: number;
  deletedAt: string;
  name: string;
  priceCents: number;
  categoryName: string | null;
}) => ({
  name: item.name,
  detail: [item.categoryName, formatPrice(item.priceCents / 100)]
    .filter(Boolean)
    .join(" · "),
});

const handleDeleteMenuItem = (item: MenuItemData) =>
  confirmDelete(t("menu.confirms.deleteItem", { name: item.name }), () =>
    deleteMenuItem(item),
  );

// ── Highlight item from cross-module navigation ──
watch(
  () => route.query.highlightItem,
  async (itemIdStr) => {
    if (!itemIdStr) {
      highlightedItemId.value = null;
      return;
    }
    const itemId = Number(itemIdStr);
    if (isNaN(itemId)) return;

    const item = menuItems.value.find((m) => m.id === itemId);
    if (item) {
      selectedCategoryId.value = item.categoryId;
      searchQuery.value = "";
      statusFilter.value = "all";
    }

    highlightedItemId.value = itemId;

    await nextTick();
    await nextTick();
    if (isCompact.value) {
      document
        .querySelector(`[data-testid="admin-menu-item-${itemId}"]`)
        ?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    } else {
      menuGridRef.value?.scrollToMenuItem(itemId);
    }

    setTimeout(() => {
      highlightedItemId.value = null;
    }, 3000);
  },
  { immediate: true },
);

onMounted(() => {
  fetchMenu();
});
</script>
