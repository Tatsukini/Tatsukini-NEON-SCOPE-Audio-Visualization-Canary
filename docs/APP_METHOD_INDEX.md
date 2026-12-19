# NEON//SCOPE · app 领域模块方法索引

> `js/app.js` 只剩导入、常量、`NeonScopeApp` 构造器、`__APP_CTX` 装配和 `boot()`。
> 其余 450 个 `NeonScopeApp` 方法在 `js/app/*.js` 的 mixin 里（`Object.assign(NeonScopeApp.prototype, …)` 安装）。
> 找代码：先在本文件搜方法名或关键词，再去对应文件。行号可能随修改变化，模块归属较稳定。

## 方法 → 文件（快速查）

```text
_actionArg  ->  js/app/action-builder.js
_openActionBuilder  ->  js/app/action-builder.js
_fillActionBuilderFromCue  ->  js/app/action-builder.js
_closeActionBuilder  ->  js/app/action-builder.js
_actionField  ->  js/app/action-builder.js
_actionPager  ->  js/app/action-builder.js
_actionTextarea  ->  js/app/action-builder.js
_actionSelect  ->  js/app/action-builder.js
_captureActionBuilderSnapshot  ->  js/app/action-builder.js
_setActionBuilderPage  ->  js/app/action-builder.js
_resetActionBuilderFields  ->  js/app/action-builder.js
_renderActionBuilderFields  ->  js/app/action-builder.js
_actionFieldValue  ->  js/app/action-builder.js
_generateActionLine  ->  js/app/action-builder.js
_updateActionBuilderPreview  ->  js/app/action-builder.js
_autoSeedModfxKeys  ->  js/app/action-builder.js
_recordModuleToCue  ->  js/app/action-builder.js
_insertActionFromBuilder  ->  js/app/action-builder.js
_renderAnimationCues  ->  js/app/action-builder.js
_toggleFocus  ->  js/app/app-core.js
_modalElement  ->  js/app/app-core.js
_openModal  ->  js/app/app-core.js
_closeModal  ->  js/app/app-core.js
_openSettings  ->  js/app/app-core.js
_listSaveNames  ->  js/app/app-core.js
_nextArchiveName  ->  js/app/app-core.js
_newArchiveFlow  ->  js/app/app-core.js
_beginFreshProject  ->  js/app/app-core.js
_checkHealth  ->  js/app/app-core.js
_persist  ->  js/app/app-core.js
_saveDebounced  ->  js/app/app-core.js
_saveNow  ->  js/app/app-core.js
_toast  ->  js/app/app-core.js
_archiveSettingsForSave  ->  js/app/archive.js
_archiveSettingsForImport  ->  js/app/archive.js
_buildArchive  ->  js/app/archive.js
_buildArchivePackage  ->  js/app/archive.js
_saveArchive  ->  js/app/archive.js
_hostPickFiles  ->  js/app/archive.js
_pickIntoInput  ->  js/app/archive.js
_openFilePicker  ->  js/app/archive.js
_pickArchive  ->  js/app/archive.js
_importArchive  ->  js/app/archive.js
_layoutSlots  ->  js/app/archive.js
_layoutPayload  ->  js/app/archive.js
_renderLayoutSlotInfo  ->  js/app/archive.js
_saveLayoutSlot  ->  js/app/archive.js
_applyLayout  ->  js/app/archive.js
_loadLayoutSlot  ->  js/app/archive.js
_exportLayoutSlot  ->  js/app/archive.js
_importLayoutFile  ->  js/app/archive.js
_importZipArchive  ->  js/app/archive.js
_applyArchive  ->  js/app/archive.js
_notifyChannelMigration  ->  js/app/autosave.js
_consumeNewProject  ->  js/app/autosave.js
_armSessionBaseline  ->  js/app/autosave.js
_sessionHasChanges  ->  js/app/autosave.js
_consumeForceRestore  ->  js/app/autosave.js
_flagForceRestore  ->  js/app/autosave.js
_clearSessionResidue  ->  js/app/autosave.js
_scheduleAutoSave  ->  js/app/autosave.js
_markDirty  ->  js/app/autosave.js
_projectSignature  ->  js/app/autosave.js
_autoSaveTick  ->  js/app/autosave.js
_flushAutoSave  ->  js/app/autosave.js
_showAutosaveOverlay  ->  js/app/autosave.js
_finishAutosaveOverlay  ->  js/app/autosave.js
_flushExitAutosave  ->  js/app/autosave.js
_autosaveQuery  ->  js/app/autosave.js
_restoreAutosaveArchive  ->  js/app/autosave.js
_restorePendingArchive  ->  js/app/autosave.js
_loadDemo  ->  js/app/autosave.js
_loadBundledMidi  ->  js/app/autosave.js
_openExport  ->  js/app/export-ui.js
_exportPresetLabel  ->  js/app/export-ui.js
_containerCodecs  ->  js/app/export-ui.js
_containerAudio  ->  js/app/export-ui.js
_defaultCodec  ->  js/app/export-ui.js
_codecAvailable  ->  js/app/export-ui.js
_directExportAvailable  ->  js/app/export-ui.js
_hwEncoderMap  ->  js/app/export-ui.js
_resolveEncoderName  ->  js/app/export-ui.js
_availableHwVendors  ->  js/app/export-ui.js
_normalizeExportSettings  ->  js/app/export-ui.js
_setExportAdvPage  ->  js/app/export-ui.js
_exportAudioOnlyWav  ->  js/app/export-ui.js
_convertAudioOnly  ->  js/app/export-ui.js
_exportAudioOnlyFlac  ->  js/app/export-ui.js
_toggleExportAdvanced  ->  js/app/export-ui.js
_syncExportUI  ->  js/app/export-ui.js
_exportDuration  ->  js/app/export-ui.js
_startExport  ->  js/app/export-ui.js
_bindInfoAnimationUI  ->  js/app/info-keyframes.js
_bindKeyframeEditor  ->  js/app/info-keyframes.js
_openKeyframeMenu  ->  js/app/info-keyframes.js
_closeKeyframeMenu  ->  js/app/info-keyframes.js
_automationCue  ->  js/app/info-keyframes.js
_automationSpan  ->  js/app/info-keyframes.js
_automationSpec  ->  js/app/info-keyframes.js
_automationBase  ->  js/app/info-keyframes.js
_ensureAutomation  ->  js/app/info-keyframes.js
_openKeyframeEditor  ->  js/app/info-keyframes.js
_renderKeyframeEditor  ->  js/app/info-keyframes.js
_syncKeyframeSelection  ->  js/app/info-keyframes.js
_syncKeyframeRows  ->  js/app/info-keyframes.js
_renderAutomationGraph  ->  js/app/info-keyframes.js
_automationPointFromEvent  ->  js/app/info-keyframes.js
_onAutomationGraphPointer  ->  js/app/info-keyframes.js
_onAutomationFieldInput  ->  js/app/info-keyframes.js
_addAutomationKey  ->  js/app/info-keyframes.js
_deleteAutomationKey  ->  js/app/info-keyframes.js
_onAutomationListChange  ->  js/app/info-keyframes.js
_pickInfoCover  ->  js/app/info-keyframes.js
_applyIncomingCoverImage  ->  js/app/info-keyframes.js
_loadInfoCover  ->  js/app/info-keyframes.js
_syncInfoPanel  ->  js/app/info-keyframes.js
_initAlphaNotice  ->  js/app/lifecycle.js
_enterSettingsStandalone  ->  js/app/lifecycle.js
_bindNativeBridge  ->  js/app/lifecycle.js
_applyIncomingBackgroundImage  ->  js/app/lifecycle.js
_pickBackgroundImage  ->  js/app/lifecycle.js
_storeBackgroundImage  ->  js/app/lifecycle.js
_restoreBackgroundImage  ->  js/app/lifecycle.js
_storeBackgroundThumbnail  ->  js/app/lifecycle.js
_loadBackgroundThumbnailForSettings  ->  js/app/lifecycle.js
_bindExternalSettingsSync  ->  js/app/lifecycle.js
_applyExternalSettings  ->  js/app/lifecycle.js
_cacheDom  ->  js/app/lifecycle.js
_loadPersisted  ->  js/app/lifecycle.js
_sanitizeModules  ->  js/app/lifecycle.js
_applySettingsToState  ->  js/app/lifecycle.js
_applyLanguage  ->  js/app/lifecycle.js
_applySfxSettings  ->  js/app/lifecycle.js
_bindSfx  ->  js/app/lifecycle.js
_initVisualizer  ->  js/app/lifecycle.js
_setBusyTrack  ->  js/app/modules.js
_loadAudioFile  ->  js/app/modules.js
_loadMidiFile  ->  js/app/modules.js
_loadMidiFiles  ->  js/app/modules.js
_ensurePianoRoll  ->  js/app/modules.js
_handleLibraryClick  ->  js/app/modules.js
_handleLibraryRow  ->  js/app/modules.js
_toggleTypeVisibility  ->  js/app/modules.js
_renderLibrary  ->  js/app/modules.js
_findPlacement  ->  js/app/modules.js
_addModule  ->  js/app/modules.js
_selected  ->  js/app/modules.js
_syncSelectionUI  ->  js/app/modules.js
_syncGeometryFields  ->  js/app/modules.js
_syncModuleColorFields  ->  js/app/modules.js
_moduleOptionValue  ->  js/app/modules.js
_formatStepValue  ->  js/app/modules.js
_moduleSchema  ->  js/app/modules.js
_syncModuleOptions  ->  js/app/modules.js
_midiTrackOptions  ->  js/app/modules.js
_midiMasterModule  ->  js/app/modules.js
_midiBusOptions  ->  js/app/modules.js
_midiBusId  ->  js/app/modules.js
_setBusOption  ->  js/app/modules.js
_mirrorBusToProject  ->  js/app/modules.js
_seedMidiBusFromProject  ->  js/app/modules.js
_rebuildMidiMerged  ->  js/app/modules.js
_pruneMidiLayers  ->  js/app/modules.js
_deleteMidiLayer  ->  js/app/modules.js
_clearMidiFiles  ->  js/app/modules.js
_ensureMidiMaster  ->  js/app/modules.js
_midiLayerModule  ->  js/app/modules.js
_midiTrackOrder  ->  js/app/modules.js
_moveMidiTrack  ->  js/app/modules.js
_deleteMidiTrack  ->  js/app/modules.js
_renderMidiBus  ->  js/app/modules.js
_busMidiModule  ->  js/app/modules.js
_bindMidiBus  ->  js/app/modules.js
_sanitizeDrumTracks  ->  js/app/modules.js
_ensureDrumBoard  ->  js/app/modules.js
_drumSteps  ->  js/app/modules.js
_drumTempo  ->  js/app/modules.js
_sampleDrumPattern  ->  js/app/modules.js
_applyTimeSignature  ->  js/app/modules.js
_renderDrumBoard  ->  js/app/modules.js
_bindDrumBoard  ->  js/app/modules.js
_deleteSelected  ->  js/app/modules.js
_duplicateSelected  ->  js/app/modules.js
_layerSelected  ->  js/app/modules.js
_centerSelected  ->  js/app/modules.js
_panelElements  ->  js/app/panels.js
_initPanels  ->  js/app/panels.js
_panelViewport  ->  js/app/panels.js
_panelDefaults  ->  js/app/panels.js
_applyPanelState  ->  js/app/panels.js
_bindPanels  ->  js/app/panels.js
_bindPanelDrag  ->  js/app/panels.js
_togglePanelFloat  ->  js/app/panels.js
_closePanel  ->  js/app/panels.js
_togglePanelFromMenu  ->  js/app/panels.js
_togglePanelMenu  ->  js/app/panels.js
_openPanelMenu  ->  js/app/panels.js
_closePanelMenu  ->  js/app/panels.js
_renderPanelMenu  ->  js/app/panels.js
_resetPanels  ->  js/app/panels.js
_savePanelState  ->  js/app/panels.js
_initSubpanels  ->  js/app/panels.js
_subpanelDefaults  ->  js/app/panels.js
_applySubpanelState  ->  js/app/panels.js
_syncSubpanelResizers  ->  js/app/panels.js
_bindResizeHandles  ->  js/app/panels.js
_bindSubpanelEvents  ->  js/app/panels.js
_bindSubpanelDrag  ->  js/app/panels.js
_toggleSubpanelFloat  ->  js/app/panels.js
_ensureSubpanelParent  ->  js/app/panels.js
_closeSubpanel  ->  js/app/panels.js
_toggleSubpanelFromMenu  ->  js/app/panels.js
_resetSubpanels  ->  js/app/panels.js
_renderSubpanelMenu  ->  js/app/panels.js
_setupDragDrop  ->  js/app/playback.js
_setEngineStatus  ->  js/app/playback.js
_onAudioState  ->  js/app/playback.js
_onTrackEnded  ->  js/app/playback.js
_togglePlay  ->  js/app/playback.js
_toggleLoop  ->  js/app/playback.js
_setSnap  ->  js/app/playback.js
_setEditing  ->  js/app/playback.js
_syncCanvasMeta  ->  js/app/playback.js
_syncWatermark  ->  js/app/playback.js
_onTick  ->  js/app/playback.js
_updateTransport  ->  js/app/playback.js
_drawSeekWave  ->  js/app/playback.js
_refreshTrackUI  ->  js/app/playback.js
_updateStartOverlay  ->  js/app/playback.js
_boot  ->  js/app/playback.js
_pluginRecords  ->  js/app/plugins.js
_savePluginRecords  ->  js/app/plugins.js
_dedupePluginRecords  ->  js/app/plugins.js
_readPluginJson  ->  js/app/plugins.js
_writePluginJson  ->  js/app/plugins.js
_pluginSettingsSchema  ->  js/app/plugins.js
_pluginSettingsSchemaShape  ->  js/app/plugins.js
_dispatchPluginSettings  ->  js/app/plugins.js
_pluginNotifySettingsChanged  ->  js/app/plugins.js
_pluginSettingsValues  ->  js/app/plugins.js
_pluginSettingsSet  ->  js/app/plugins.js
_pluginDataApi  ->  js/app/plugins.js
_pluginAssetStore  ->  js/app/plugins.js
_pluginAssetDataUrl  ->  js/app/plugins.js
_imageFileToDataUrl  ->  js/app/plugins.js
_pluginAssetPut  ->  js/app/plugins.js
_pluginAssetImage  ->  js/app/plugins.js
_pluginAssetsApi  ->  js/app/plugins.js
_pluginPermissions  ->  js/app/plugins.js
_pluginCan  ->  js/app/plugins.js
_requirePluginPermission  ->  js/app/plugins.js
_pluginEvents  ->  js/app/plugins.js
_pluginOn  ->  js/app/plugins.js
_emitPluginEvent  ->  js/app/plugins.js
_transportSnapshot  ->  js/app/plugins.js
_pluginImageFromUrl  ->  js/app/plugins.js
_pluginLoadImage  ->  js/app/plugins.js
_normalizeProxyHeaders  ->  js/app/plugins.js
_pluginProxyFetch  ->  js/app/plugins.js
_pluginNetFetch  ->  js/app/plugins.js
_clearPluginScopedData  ->  js/app/plugins.js
_validPluginName  ->  js/app/plugins.js
_esc  ->  js/app/plugins.js
_pluginUpdateModule  ->  js/app/plugins.js
_renderPluginInspectorSections  ->  js/app/plugins.js
_addonManagerRepo  ->  js/app/plugins.js
_pluginManagerAvailable  ->  js/app/plugins.js
_installAddonManager  ->  js/app/plugins.js
_renderPluginSettingsPanels  ->  js/app/plugins.js
_renderPluginManager  ->  js/app/plugins.js
_renderPluginSettingsPanel  ->  js/app/plugins.js
_fetchPluginText  ->  js/app/plugins.js
_validatePluginManifest  ->  js/app/plugins.js
_pluginIconDataFromUrl  ->  js/app/plugins.js
_pluginIconDataFromFile  ->  js/app/plugins.js
_confirmPluginPermissions  ->  js/app/plugins.js
_fetchGithubRef  ->  js/app/plugins.js
_fetchGithubFile  ->  js/app/plugins.js
_fetchGithubPlugin  ->  js/app/plugins.js
_fetchPnpmPlugin  ->  js/app/plugins.js
_addonPackName  ->  js/app/plugins.js
_exportAddonPack  ->  js/app/plugins.js
_importAddonPackFile  ->  js/app/plugins.js
_openMarket  ->  js/app/plugins.js
_closeMarket  ->  js/app/plugins.js
_renderMarket  ->  js/app/plugins.js
_marketCard  ->  js/app/plugins.js
_pluginHistory  ->  js/app/plugins.js
_installPlugin  ->  js/app/plugins.js
_installPluginSource  ->  js/app/plugins.js
_installLocalPluginFiles  ->  js/app/plugins.js
_checkPluginUpdates  ->  js/app/plugins.js
_versionNewer  ->  js/app/plugins.js
_fetchPluginUpdate  ->  js/app/plugins.js
_applyPluginUpdates  ->  js/app/plugins.js
_reloadPlugin  ->  js/app/plugins.js
_pluginPersistRecord  ->  js/app/plugins.js
_pluginCodeHash  ->  js/app/plugins.js
_notifyPluginsChanged  ->  js/app/plugins.js
_watchPluginChangesAcrossWindows  ->  js/app/plugins.js
_activatePlugin  ->  js/app/plugins.js
_buildPluginModule  ->  js/app/plugins.js
_hookState  ->  js/app/plugins.js
_hookPriority  ->  js/app/plugins.js
_addPluginHook  ->  js/app/plugins.js
_clearPluginHooks  ->  js/app/plugins.js
_emitPluginHook  ->  js/app/plugins.js
_applyPluginHook  ->  js/app/plugins.js
_hookNames  ->  js/app/plugins.js
_loadEnabledPlugins  ->  js/app/plugins.js
_ensureAddonApi  ->  js/app/plugins.js
_orderedPluginRecords  ->  js/app/plugins.js
_pluginLoadWarning  ->  js/app/plugins.js
_reloadPluginsFromStorage  ->  js/app/plugins.js
_restorePluginModulesFromStorage  ->  js/app/plugins.js
_removePluginModules  ->  js/app/plugins.js
_removePlugin  ->  js/app/plugins.js
_togglePlugin  ->  js/app/plugins.js
_bindModuleMenuUI  ->  js/app/settings-power.js
_openModuleMenu  ->  js/app/settings-power.js
_closeModuleMenu  ->  js/app/settings-power.js
_runModuleMenuAction  ->  js/app/settings-power.js
_broadcastHardwareStats  ->  js/app/settings-power.js
_hardwareStats  ->  js/app/settings-power.js
_hardwareProfile  ->  js/app/settings-power.js
_applyHardwareAuto  ->  js/app/settings-power.js
_syncQualityInputs  ->  js/app/settings-power.js
_startHardwareMonitor  ->  js/app/settings-power.js
_stopHardwareMonitor  ->  js/app/settings-power.js
_drawHwChart  ->  js/app/settings-power.js
_optimizeHardware  ->  js/app/settings-power.js
_resetHardwareSettings  ->  js/app/settings-power.js
_syncSettingsUI  ->  js/app/settings-power.js
_syncBgColorUI  ->  js/app/settings-power.js
_syncBgModeUI  ->  js/app/settings-power.js
_syncRendererUI  ->  js/app/settings-power.js
_setBgMode  ->  js/app/settings-power.js
_loadBackgroundFile  ->  js/app/settings-power.js
_removeBackground  ->  js/app/settings-power.js
_refreshBgPreview  ->  js/app/settings-power.js
_switchSettingsTab  ->  js/app/shortcuts.js
_bindSettingsKeybindLabels  ->  js/app/shortcuts.js
_bindWindowDrag  ->  js/app/shortcuts.js
_setupKeyboard  ->  js/app/shortcuts.js
_startSeekHold  ->  js/app/shortcuts.js
_stopSeekHold  ->  js/app/shortcuts.js
_seekBy  ->  js/app/shortcuts.js
_isTypingTarget  ->  js/app/shortcuts.js
_handleGlobalKeydown  ->  js/app/shortcuts.js
_runShortcut  ->  js/app/shortcuts.js
_bindShortcutUI  ->  js/app/shortcuts.js
_openShortcuts  ->  js/app/shortcuts.js
_renderShortcutList  ->  js/app/shortcuts.js
_beginKeyCapture  ->  js/app/shortcuts.js
_cancelKeyCapture  ->  js/app/shortcuts.js
_handleCaptureKey  ->  js/app/shortcuts.js
_resetKeybinds  ->  js/app/shortcuts.js
_alignSelectedLeft  ->  js/app/theme-color.js
_applyPreset  ->  js/app/theme-color.js
_syncRangeTrackColor  ->  js/app/theme-color.js
_applyUiMode  ->  js/app/theme-color.js
_applyUiFont  ->  js/app/theme-color.js
_applyUiTheme  ->  js/app/theme-color.js
_applyUserPalette  ->  js/app/theme-color.js
_resolveThemeColors  ->  js/app/theme-color.js
_applyThemePalette  ->  js/app/theme-color.js
_setThemeColor  ->  js/app/theme-color.js
_setColorInputValue  ->  js/app/theme-color.js
_applyAccent  ->  js/app/theme-color.js
_syncAccentInputs  ->  js/app/theme-color.js
_setUiScale  ->  js/app/theme-color.js
_applyResponsiveUI  ->  js/app/theme-color.js
_pickerTargetIs  ->  js/app/theme-color.js
_openColorPicker  ->  js/app/theme-color.js
_loadPickerFromColor  ->  js/app/theme-color.js
_pickerRgb  ->  js/app/theme-color.js
_syncColorPickerUI  ->  js/app/theme-color.js
_renderColorField  ->  js/app/theme-color.js
_bindColorPickerUI  ->  js/app/theme-color.js
_bindAlphaColorInputs  ->  js/app/theme-color.js
_colorInputAttrs  ->  js/app/theme-color.js
_bindTimeline  ->  js/app/timeline.js
_openTimelineMenu  ->  js/app/timeline.js
_closeTimelineMenu  ->  js/app/timeline.js
_runTimelineMenuAction  ->  js/app/timeline.js
_showKeyframeRack  ->  js/app/timeline.js
_applyTimelineLabelWidth  ->  js/app/timeline.js
_applyTimelineLayout  ->  js/app/timeline.js
_toggleTimelineFloat  ->  js/app/timeline.js
_bindTimelineFloat  ->  js/app/timeline.js
_applyTimelineOpen  ->  js/app/timeline.js
_timelineLabel  ->  js/app/timeline.js
_addTimelineCue  ->  js/app/timeline.js
_seekFromTimeline  ->  js/app/timeline.js
_selectedTimelineCue  ->  js/app/timeline.js
_selectTimelineCue  ->  js/app/timeline.js
_deleteSelectedTimelineCue  ->  js/app/timeline.js
_animationSnapshot  ->  js/app/timeline.js
_restoreAnimationSnapshot  ->  js/app/timeline.js
_pushAnimationHistory  ->  js/app/timeline.js
_undoAnimation  ->  js/app/timeline.js
_redoAnimation  ->  js/app/timeline.js
_cancelPendingCueDelete  ->  js/app/timeline.js
_syncTimelineSelection  ->  js/app/timeline.js
_renderTimeline  ->  js/app/timeline.js
_syncTimelineLabelScroll  ->  js/app/timeline.js
_timelineAlignTargets  ->  js/app/timeline.js
_showTimelineGuide  ->  js/app/timeline.js
_hideTimelineGuide  ->  js/app/timeline.js
_normalizeCueTracks  ->  js/app/timeline.js
_setTimelineAlign  ->  js/app/timeline.js
_renderKeyframeManager  ->  js/app/timeline.js
_syncTimelinePlayhead  ->  js/app/timeline.js
_notifyNativePaths  ->  js/app/timeline.js
_chooseFolder  ->  js/app/timeline.js
_openFolder  ->  js/app/timeline.js
_pathName  ->  js/app/timeline.js
_applyAnimationScript  ->  js/app/timeline.js
_animationScriptJSON  ->  js/app/timeline.js
_exportAnimationScript  ->  js/app/timeline.js
_bindUI  ->  js/app/ui-bindings.js
_bindArchiveUI  ->  js/app/ui-misc.js
_bindConfirmUI  ->  js/app/ui-misc.js
_showConfirm  ->  js/app/ui-misc.js
_closeConfirm  ->  js/app/ui-misc.js
_bindAboutUI  ->  js/app/ui-misc.js
_runAppCommand  ->  js/app/ui-misc.js
_openExternal  ->  js/app/ui-misc.js
_renderLicenses  ->  js/app/ui-misc.js
_appVersionTuple  ->  js/app/updates.js
_compareAppVersions  ->  js/app/updates.js
_currentChannel  ->  js/app/updates.js
_channelRisks  ->  js/app/updates.js
_githubJson  ->  js/app/updates.js
_channelLatestRelease  ->  js/app/updates.js
_syncUpdateUI  ->  js/app/updates.js
_requestChannelSwitch  ->  js/app/updates.js
_confirmChannelSwitch  ->  js/app/updates.js
_backupProjectForChannelSwitch  ->  js/app/updates.js
_nativeRequest  ->  js/app/updates.js
_resolveNativeRequest  ->  js/app/updates.js
_checkAppUpdate  ->  js/app/updates.js
_downloadAppUpdate  ->  js/app/updates.js
_onAppUpdateProgress  ->  js/app/updates.js
_onAppUpdateDownloaded  ->  js/app/updates.js
_onAppUpdateError  ->  js/app/updates.js
_openStageWindow  ->  js/app/updates.js
_initStageBroadcast  ->  js/app/updates.js
_startStageFrames  ->  js/app/updates.js
_stopStageFrames  ->  js/app/updates.js
```

## 按模块清单

### `js/app/action-builder.js` — 动画动作构建器（字段表单 / 生成动作文本 / 插入）

导出：`actionBuilderMixin(ctx)` · 19 个方法 · 约 540 行

`_actionArg`、`_openActionBuilder`、`_fillActionBuilderFromCue`、`_closeActionBuilder`、`_actionField`、`_actionPager`、`_actionTextarea`、`_actionSelect`、`_captureActionBuilderSnapshot`、`_setActionBuilderPage`、`_resetActionBuilderFields`、`_renderActionBuilderFields`、`_actionFieldValue`、`_generateActionLine`、`_updateActionBuilderPreview`、`_autoSeedModfxKeys`、`_recordModuleToCue`、`_insertActionFromBuilder`、`_renderAnimationCues`

### `js/app/app-core.js` — 专注模式 / 弹窗 / 新工程流程 / 健康检查 / 持久化保存 / toast

导出：`appCoreMixin(ctx)` · 14 个方法 · 约 248 行

`_toggleFocus`、`_modalElement`、`_openModal`、`_closeModal`、`_openSettings`、`_listSaveNames`、`_nextArchiveName`、`_newArchiveFlow`、`_beginFreshProject`、`_checkHealth`、`_persist`、`_saveDebounced`、`_saveNow`、`_toast`

### `js/app/archive.js` — 工程存档（.NEON）读写 / 布局槽 / 文件选择与读取

导出：`archiveMixin(ctx)` · 20 个方法 · 约 458 行

`_archiveSettingsForSave`、`_archiveSettingsForImport`、`_buildArchive`、`_buildArchivePackage`、`_saveArchive`、`_hostPickFiles`、`_pickIntoInput`、`_openFilePicker`、`_pickArchive`、`_importArchive`、`_layoutSlots`、`_layoutPayload`、`_renderLayoutSlotInfo`、`_saveLayoutSlot`、`_applyLayout`、`_loadLayoutSlot`、`_exportLayoutSlot`、`_importLayoutFile`、`_importZipArchive`、`_applyArchive`

### `js/app/autosave.js` — 自动存档、退出冲洗、会话恢复、示例音轨与音频/MIDI 装载

导出：`autosaveMixin(ctx)` · 20 个方法 · 约 405 行

`_notifyChannelMigration`、`_consumeNewProject`、`_armSessionBaseline`、`_sessionHasChanges`、`_consumeForceRestore`、`_flagForceRestore`、`_clearSessionResidue`、`_scheduleAutoSave`、`_markDirty`、`_projectSignature`、`_autoSaveTick`、`_flushAutoSave`、`_showAutosaveOverlay`、`_finishAutosaveOverlay`、`_flushExitAutosave`、`_autosaveQuery`、`_restoreAutosaveArchive`、`_restorePendingArchive`、`_loadDemo`、`_loadBundledMidi`

### `js/app/export-ui.js` — 导出面板 UI / 导出设置 / 纯音频导出 / 开始录制导出

导出：`exportUiMixin(ctx)` · 19 个方法 · 约 498 行

`_openExport`、`_exportPresetLabel`、`_containerCodecs`、`_containerAudio`、`_defaultCodec`、`_codecAvailable`、`_directExportAvailable`、`_hwEncoderMap`、`_resolveEncoderName`、`_availableHwVendors`、`_normalizeExportSettings`、`_setExportAdvPage`、`_exportAudioOnlyWav`、`_convertAudioOnly`、`_exportAudioOnlyFlac`、`_toggleExportAdvanced`、`_syncExportUI`、`_exportDuration`、`_startExport`

### `js/app/info-keyframes.js` — 歌曲信息、封面、关键帧编辑器、自动化曲线

导出：`infoKeyframesMixin(ctx)` · 24 个方法 · 约 641 行

`_bindInfoAnimationUI`、`_bindKeyframeEditor`、`_openKeyframeMenu`、`_closeKeyframeMenu`、`_automationCue`、`_automationSpan`、`_automationSpec`、`_automationBase`、`_ensureAutomation`、`_openKeyframeEditor`、`_renderKeyframeEditor`、`_syncKeyframeSelection`、`_syncKeyframeRows`、`_renderAutomationGraph`、`_automationPointFromEvent`、`_onAutomationGraphPointer`、`_onAutomationFieldInput`、`_addAutomationKey`、`_deleteAutomationKey`、`_onAutomationListChange`、`_pickInfoCover`、`_applyIncomingCoverImage`、`_loadInfoCover`、`_syncInfoPanel`

### `js/app/lifecycle.js` — 启动 / 设置加载 / 状态归一化 / 原生桥接基础

导出：`lifecycleMixin(ctx)` · 19 个方法 · 约 918 行

`_initAlphaNotice`、`_enterSettingsStandalone`、`_bindNativeBridge`、`_applyIncomingBackgroundImage`、`_pickBackgroundImage`、`_storeBackgroundImage`、`_restoreBackgroundImage`、`_storeBackgroundThumbnail`、`_loadBackgroundThumbnailForSettings`、`_bindExternalSettingsSync`、`_applyExternalSettings`、`_cacheDom`、`_loadPersisted`、`_sanitizeModules`、`_applySettingsToState`、`_applyLanguage`、`_applySfxSettings`、`_bindSfx`、`_initVisualizer`

### `js/app/modules.js` — 模块库 / 添加 / 选中 / 几何属性 / MIDI 总线 / 鼓机步进板

导出：`modulesMixin(ctx)` · 50 个方法 · 约 1349 行

`_setBusyTrack`、`_loadAudioFile`、`_loadMidiFile`、`_loadMidiFiles`、`_ensurePianoRoll`、`_handleLibraryClick`、`_handleLibraryRow`、`_toggleTypeVisibility`、`_renderLibrary`、`_findPlacement`、`_addModule`、`_selected`、`_syncSelectionUI`、`_syncGeometryFields`、`_syncModuleColorFields`、`_moduleOptionValue`、`_formatStepValue`、`_moduleSchema`、`_syncModuleOptions`、`_midiTrackOptions`、`_midiMasterModule`、`_midiBusOptions`、`_midiBusId`、`_setBusOption`、`_mirrorBusToProject`、`_seedMidiBusFromProject`、`_rebuildMidiMerged`、`_pruneMidiLayers`、`_deleteMidiLayer`、`_clearMidiFiles`、`_ensureMidiMaster`、`_midiLayerModule`、`_midiTrackOrder`、`_moveMidiTrack`、`_deleteMidiTrack`、`_renderMidiBus`、`_busMidiModule`、`_bindMidiBus`、`_sanitizeDrumTracks`、`_ensureDrumBoard`、`_drumSteps`、`_drumTempo`、`_sampleDrumPattern`、`_applyTimeSignature`、`_renderDrumBoard`、`_bindDrumBoard`、`_deleteSelected`、`_duplicateSelected`、`_layerSelected`、`_centerSelected`

### `js/app/panels.js` — 面板 / 子面板：浮动、拖拽、显隐、布局记忆

导出：`panelsMixin(ctx)` · 29 个方法 · 约 671 行

`_panelElements`、`_initPanels`、`_panelViewport`、`_panelDefaults`、`_applyPanelState`、`_bindPanels`、`_bindPanelDrag`、`_togglePanelFloat`、`_closePanel`、`_togglePanelFromMenu`、`_togglePanelMenu`、`_openPanelMenu`、`_closePanelMenu`、`_renderPanelMenu`、`_resetPanels`、`_savePanelState`、`_initSubpanels`、`_subpanelDefaults`、`_applySubpanelState`、`_syncSubpanelResizers`、`_bindResizeHandles`、`_bindSubpanelEvents`、`_bindSubpanelDrag`、`_toggleSubpanelFloat`、`_ensureSubpanelParent`、`_closeSubpanel`、`_toggleSubpanelFromMenu`、`_resetSubpanels`、`_renderSubpanelMenu`

### `js/app/playback.js` — 播放/暂停/跳转、音频状态、tick、开始遮罩、启动引导（_boot）

导出：`playbackMixin(ctx)` · 16 个方法 · 约 317 行

`_setupDragDrop`、`_setEngineStatus`、`_onAudioState`、`_onTrackEnded`、`_togglePlay`、`_toggleLoop`、`_setSnap`、`_setEditing`、`_syncCanvasMeta`、`_syncWatermark`、`_onTick`、`_updateTransport`、`_drawSeekWave`、`_refreshTrackUI`、`_updateStartOverlay`、`_boot`

### `js/app/plugins.js` — 插件系统：安装 / 权限 / 钩子 / 设置面板 / 插件市场 / 插件包

导出：`pluginsMixin(ctx)` · 88 个方法 · 约 2156 行

`_pluginRecords`、`_savePluginRecords`、`_dedupePluginRecords`、`_readPluginJson`、`_writePluginJson`、`_pluginSettingsSchema`、`_pluginSettingsSchemaShape`、`_dispatchPluginSettings`、`_pluginNotifySettingsChanged`、`_pluginSettingsValues`、`_pluginSettingsSet`、`_pluginDataApi`、`_pluginAssetStore`、`_pluginAssetDataUrl`、`_imageFileToDataUrl`、`_pluginAssetPut`、`_pluginAssetImage`、`_pluginAssetsApi`、`_pluginPermissions`、`_pluginCan`、`_requirePluginPermission`、`_pluginEvents`、`_pluginOn`、`_emitPluginEvent`、`_transportSnapshot`、`_pluginImageFromUrl`、`_pluginLoadImage`、`_normalizeProxyHeaders`、`_pluginProxyFetch`、`_pluginNetFetch`、`_clearPluginScopedData`、`_validPluginName`、`_esc`、`_pluginUpdateModule`、`_renderPluginInspectorSections`、`_addonManagerRepo`、`_pluginManagerAvailable`、`_installAddonManager`、`_renderPluginSettingsPanels`、`_renderPluginManager`、`_renderPluginSettingsPanel`、`_fetchPluginText`、`_validatePluginManifest`、`_pluginIconDataFromUrl`、`_pluginIconDataFromFile`、`_confirmPluginPermissions`、`_fetchGithubRef`、`_fetchGithubFile`、`_fetchGithubPlugin`、`_fetchPnpmPlugin`、`_addonPackName`、`_exportAddonPack`、`_importAddonPackFile`、`_openMarket`、`_closeMarket`、`_renderMarket`、`_marketCard`、`_pluginHistory`、`_installPlugin`、`_installPluginSource`、`_installLocalPluginFiles`、`_checkPluginUpdates`、`_versionNewer`、`_fetchPluginUpdate`、`_applyPluginUpdates`、`_reloadPlugin`、`_pluginPersistRecord`、`_pluginCodeHash`、`_notifyPluginsChanged`、`_watchPluginChangesAcrossWindows`、`_activatePlugin`、`_buildPluginModule`、`_hookState`、`_hookPriority`、`_addPluginHook`、`_clearPluginHooks`、`_emitPluginHook`、`_applyPluginHook`、`_hookNames`、`_loadEnabledPlugins`、`_ensureAddonApi`、`_orderedPluginRecords`、`_pluginLoadWarning`、`_reloadPluginsFromStorage`、`_restorePluginModulesFromStorage`、`_removePluginModules`、`_removePlugin`、`_togglePlugin`

### `js/app/settings-power.js` — 模块右键菜单 / 硬件监控与配额 / 设置同步 / 背景图片设置

导出：`settingsPowerMixin(ctx)` · 22 个方法 · 约 519 行

`_bindModuleMenuUI`、`_openModuleMenu`、`_closeModuleMenu`、`_runModuleMenuAction`、`_broadcastHardwareStats`、`_hardwareStats`、`_hardwareProfile`、`_applyHardwareAuto`、`_syncQualityInputs`、`_startHardwareMonitor`、`_stopHardwareMonitor`、`_drawHwChart`、`_optimizeHardware`、`_resetHardwareSettings`、`_syncSettingsUI`、`_syncBgColorUI`、`_syncBgModeUI`、`_syncRendererUI`、`_setBgMode`、`_loadBackgroundFile`、`_removeBackground`、`_refreshBgPreview`

### `js/app/shortcuts.js` — shortcuts：全局按键、动作分发、键位录制与映射表

导出：`shortcutsMixin(ctx)` · 17 个方法 · 约 393 行

`_switchSettingsTab`、`_bindSettingsKeybindLabels`、`_bindWindowDrag`、`_setupKeyboard`、`_startSeekHold`、`_stopSeekHold`、`_seekBy`、`_isTypingTarget`、`_handleGlobalKeydown`、`_runShortcut`、`_bindShortcutUI`、`_openShortcuts`、`_renderShortcutList`、`_beginKeyCapture`、`_cancelKeyCapture`、`_handleCaptureKey`、`_resetKeybinds`

### `js/app/theme-color.js` — 预设布局应用 / 主题配色 / 界面缩放 / 颜色选择器

导出：`themeColorMixin(ctx)` · 24 个方法 · 约 559 行

`_alignSelectedLeft`、`_applyPreset`、`_syncRangeTrackColor`、`_applyUiMode`、`_applyUiFont`、`_applyUiTheme`、`_applyUserPalette`、`_resolveThemeColors`、`_applyThemePalette`、`_setThemeColor`、`_setColorInputValue`、`_applyAccent`、`_syncAccentInputs`、`_setUiScale`、`_applyResponsiveUI`、`_pickerTargetIs`、`_openColorPicker`、`_loadPickerFromColor`、`_pickerRgb`、`_syncColorPickerUI`、`_renderColorField`、`_bindColorPickerUI`、`_bindAlphaColorInputs`、`_colorInputAttrs`

### `js/app/timeline.js` — 时间轴 / 关键帧动画 / 动画脚本 / 动作时间线

导出：`timelineMixin(ctx)` · 39 个方法 · 约 1000 行

`_bindTimeline`、`_openTimelineMenu`、`_closeTimelineMenu`、`_runTimelineMenuAction`、`_showKeyframeRack`、`_applyTimelineLabelWidth`、`_applyTimelineLayout`、`_toggleTimelineFloat`、`_bindTimelineFloat`、`_applyTimelineOpen`、`_timelineLabel`、`_addTimelineCue`、`_seekFromTimeline`、`_selectedTimelineCue`、`_selectTimelineCue`、`_deleteSelectedTimelineCue`、`_animationSnapshot`、`_restoreAnimationSnapshot`、`_pushAnimationHistory`、`_undoAnimation`、`_redoAnimation`、`_cancelPendingCueDelete`、`_syncTimelineSelection`、`_renderTimeline`、`_syncTimelineLabelScroll`、`_timelineAlignTargets`、`_showTimelineGuide`、`_hideTimelineGuide`、`_normalizeCueTracks`、`_setTimelineAlign`、`_renderKeyframeManager`、`_syncTimelinePlayhead`、`_notifyNativePaths`、`_chooseFolder`、`_openFolder`、`_pathName`、`_applyAnimationScript`、`_animationScriptJSON`、`_exportAnimationScript`

### `js/app/ui-bindings.js` — _bindUI：所有 DOM 控件的事件绑定（启动时执行一次）

导出：`uiBindingsMixin(ctx)` · 1 个方法 · 约 824 行

`_bindUI`

### `js/app/ui-misc.js` — 存档栏 UI、确认框、关于页、应用命令

导出：`uiMiscMixin(ctx)` · 8 个方法 · 约 419 行

`_bindArchiveUI`、`_bindConfirmUI`、`_showConfirm`、`_closeConfirm`、`_bindAboutUI`、`_runAppCommand`、`_openExternal`、`_renderLicenses`

### `js/app/updates.js` — 版本比较 / 更新通道 / 更新下载 / 独立舞台窗口

导出：`updatesMixin(ctx)` · 21 个方法 · 约 419 行

`_appVersionTuple`、`_compareAppVersions`、`_currentChannel`、`_channelRisks`、`_githubJson`、`_channelLatestRelease`、`_syncUpdateUI`、`_requestChannelSwitch`、`_confirmChannelSwitch`、`_backupProjectForChannelSwitch`、`_nativeRequest`、`_resolveNativeRequest`、`_checkAppUpdate`、`_downloadAppUpdate`、`_onAppUpdateProgress`、`_onAppUpdateDownloaded`、`_onAppUpdateError`、`_openStageWindow`、`_initStageBroadcast`、`_startStageFrames`、`_stopStageFrames`

