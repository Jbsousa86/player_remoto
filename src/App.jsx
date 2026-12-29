import React, { useState, useEffect, useCallback, useRef } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import PairingScreen from './components/PairingScreen';
import PlayerScreen from './components/PlayerScreen';
import AdminPanel from './components/AdminPanel';
import AdminLogin from './components/AdminLogin';
import OperatorPanel from './components/OperatorPanel';
import ErrorBoundary from './components/ErrorBoundary'; // Import ErrorBoundary
import { syncService } from './lib/syncService';
import { useScreenSize } from './lib/useScreenSize';
import { ScreenSizeProvider } from './lib/ScreenSizeContext';
import { Maximize, WifiOff } from 'lucide-react';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { mediaCache } from './lib/mediaCache';

function PlayerContainer() {
  const screenSize = useScreenSize();
  const [isPaired, setIsPaired] = useState(false);
  const [screenId, setScreenId] = useState('');
  const [playlist, setPlaylist] = useState([]);
  const [activePlaylist, setActivePlaylist] = useState([]);
  const [playlistLoaded, setPlaylistLoaded] = useState(false);
  const playlistLoadedRef = useRef(false);
  const activePlaylistRef = useRef([]);
  const [orientation, setOrientation] = useState('landscape');
  const [isMuted, setIsMuted] = useState(true);
  const [volume, setVolume] = useState(100);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isStopped, setIsStopped] = useState(false);
  const [ticker, setTicker] = useState({ text: '', isActive: false });
  const [standbyOptions, setStandbyOptions] = useState({ logo: '', background: '' });
  const [blockSchedules, setBlockSchedules] = useState({});
  const [queueEnabled, setQueueEnabled] = useState(false);
  const [queueState, setQueueState] = useState(null);
  const [weatherLocation, setWeatherLocation] = useState(null);
  const [screenTransition, setScreenTransition] = useState('fade-zoom');
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [mediaCacheStatus, setMediaCacheStatus] = useState({ cached: 0, failed: 0, total: 0 });

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    // Global error handler for debugging on TVs
    const handleGlobalError = (event) => {
      console.error('Global Error:', event.error);
      // You could even alert(event.message) here if needed for extreme debugging
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('error', handleGlobalError);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('error', handleGlobalError);
    };
  }, []);

  // Interaction Lock
  useEffect(() => {
    if (isPaired) {
      const lockKeys = (e) => {
        if (e.ctrlKey && e.shiftKey && (e.key === 'I' || e.key === 'J' || e.key === 'C')) e.preventDefault();
        if (e.key === 'F12' || e.key === 'ContextMenu') e.preventDefault();
      };
      const blockContext = (e) => e.preventDefault();
      window.addEventListener('keydown', lockKeys);
      window.addEventListener('contextmenu', blockContext);
      return () => {
        window.removeEventListener('keydown', lockKeys);
        window.removeEventListener('contextmenu', blockContext);
      };
    }
  }, [isPaired]);

  // Handle Pairing & Screen ID
  useEffect(() => {
    try {
      const savedScreenId = localStorage.getItem('totem_screen_id');
      if (savedScreenId) {
        setScreenId(savedScreenId);
        setIsPaired(true);
      }
    } catch (e) {
      console.warn('Storage not available');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleManualPair = (id) => {
    try {
      localStorage.setItem('totem_screen_id', id);
    } catch (e) { }
    setScreenId(id);
    setIsPaired(true);
  };

  // Realtime Sync from Firebase (Playlist & Commands)
  useEffect(() => {
    if (!isPaired || !screenId) return;

    console.log(`Connecting to Screen: ${screenId}`);

    // 0. Carregar o Backup Offline imediatamente
    try {
      const backup = localStorage.getItem(`totem_data_backup_${screenId}`);
      if (backup) {
        const data = JSON.parse(backup);
        if (data.playlist) {
          const backupPlaylist = data.playlist.filter(item => item.isActive !== false);
          setPlaylist(backupPlaylist);
          setActivePlaylist(backupPlaylist);
          activePlaylistRef.current = backupPlaylist;
          playlistLoadedRef.current = true;
          setPlaylistLoaded(true);
        }
        if (data.orientation) setOrientation(data.orientation);
        if (data.isMuted !== undefined) setIsMuted(data.isMuted);
        if (data.isPlaying !== undefined) setIsPlaying(data.isPlaying);
        if (data.isStopped !== undefined) setIsStopped(data.isStopped);
        if (data.volume !== undefined) setVolume(data.volume);
        if (data.ticker) setTicker(data.ticker);
        if (data.standbyOptions) setStandbyOptions(data.standbyOptions);
        if (data.blockSchedules !== undefined) setBlockSchedules(data.blockSchedules || {});
        if (data.weatherLocation !== undefined) setWeatherLocation(data.weatherLocation);
        if (data.transition) setScreenTransition(data.transition);
      }
    } catch (e) {
      console.warn('Backup offline inválido');
    }

    const unsubscribe = syncService.subscribeToScreen(screenId, (data) => {
      if (!data) return;

      // 1. Update Playlist
      if (data.playlist) {
        const newPlaylist = data.playlist.filter(item => item.isActive !== false);
        if (!playlistLoadedRef.current) {
          setActivePlaylist(newPlaylist);
          activePlaylistRef.current = newPlaylist;
          playlistLoadedRef.current = true;
        }
        setPlaylist(prev => JSON.stringify(prev) === JSON.stringify(newPlaylist) ? prev : newPlaylist);
        setPlaylistLoaded(true);
      }

      // 2. Update Orientation
      if (data.orientation) {
        setOrientation(data.orientation);
      }

      // Update Screen Transition
      if (data.transition) {
        setScreenTransition(data.transition);
      }

      // 3. Update Muted State
      if (data.isMuted !== undefined) {
        setIsMuted(data.isMuted);
      }

      // 4. Update Play/Pause State
      if (data.isPlaying !== undefined) {
        setIsPlaying(data.isPlaying);
      }

      // Update Stopped State
      if (data.isStopped !== undefined) {
        setIsStopped(data.isStopped);
      }

      // 5. Update Volume State
      if (data.volume !== undefined) {
        setVolume(data.volume);
      }

      // Update Ticker
      if (data.ticker) {
        setTicker(prev => JSON.stringify(prev) === JSON.stringify(data.ticker) ? prev : data.ticker);
      }

      // Update Standby Options
      if (data.standbyOptions) {
        setStandbyOptions(prev => JSON.stringify(prev) === JSON.stringify(data.standbyOptions) ? prev : data.standbyOptions);
      }

      // Update Queue Configuration
      if (data.queueEnabled !== undefined) {
        setQueueEnabled(data.queueEnabled);
      } else {
        setQueueEnabled(false);
      }
      if (data.queueState !== undefined) {
        setQueueState(data.queueState);
      } else {
        setQueueState(null);
      }

      // Update Block Schedules
      if (data.blockSchedules !== undefined) {
        setBlockSchedules(prev => JSON.stringify(prev) === JSON.stringify(data.blockSchedules) ? prev : (data.blockSchedules || {}));
      } else {
        setBlockSchedules(prev => Object.keys(prev).length === 0 ? prev : {});
      }

      // Update Weather Location
      if (data.weatherLocation !== undefined) {
        setWeatherLocation(prev => JSON.stringify(prev) === JSON.stringify(data.weatherLocation) ? prev : data.weatherLocation);
      }

      // Manter o Backup Local sempre atualizado
      localStorage.setItem(`totem_data_backup_${screenId}`, JSON.stringify(data));

      // 4. Check for Remote Commands (RELOAD / CLEAR_CACHE)
      if (data.command) {
        const cmdTime = data.command.timestamp;
        
        if (data.command.type === 'RELOAD') {
          const lastReload = parseInt(localStorage.getItem('last_reload_time') || '0');
          if (cmdTime > lastReload) {
            localStorage.setItem('last_reload_time', cmdTime.toString());
            console.log('🔄 Remote RELOAD command received via direct listener!');
            window.location.reload();
          }
        } else if (data.command.type === 'CLEAR_CACHE') {
          const lastClear = parseInt(localStorage.getItem('last_clear_cache_time') || '0');
          if (cmdTime > lastClear) {
            localStorage.setItem('last_clear_cache_time', cmdTime.toString());
            console.log('🧹 Remote CLEAR_CACHE command received!');
            mediaCache.clear(screenId).finally(() => window.location.reload());
          }
        }
      }
    });

    return () => unsubscribe();
  }, [isPaired, screenId]);

  useEffect(() => {
    if (!isPaired || !screenId || !playlistLoaded) return;
    let cancelled = false;
    let lastRemoteProgressAt = 0;
    let latestProgress = null;
    const reportStatus = (mediaCache) => {
      syncService.updateScreen(screenId, { mediaCache }).catch((error) => {
        console.warn('Não foi possível publicar o status do cache:', error);
      });
    };

    const alreadyActive = JSON.stringify(playlist) === JSON.stringify(activePlaylistRef.current);
    const assets = playlist.filter(item => item.type === 'image').length;
    if (!alreadyActive && isOnline) {
      // Online playback must not wait for Cache Storage. The media can stream
      // from its source while the background cache is being prepared.
      activePlaylistRef.current = playlist;
      setActivePlaylist(playlist);
    }
    reportStatus({
      state: 'preparing',
      startedAt: Date.now(),
      assets,
      message: !alreadyActive && isOnline ? 'Reprodução ativa; preparando cache em segundo plano.' : undefined,
    });
    const progressReporter = setInterval(() => {
      if (!cancelled && latestProgress?.active?.length && Date.now() - lastRemoteProgressAt >= 30000) {
        lastRemoteProgressAt = Date.now();
        reportStatus({ ...latestProgress, state: 'preparing', updatedAt: Date.now() });
      }
    }, 30000);
    mediaCache.syncPlaylist(screenId, playlist, (progress) => {
      if (cancelled) return;
      const phaseChanged = latestProgress?.phase !== progress.phase;
      const downloadStarted = !latestProgress?.active?.length && Boolean(progress.active?.length);
      const countChanged = latestProgress?.completed !== progress.completed || latestProgress?.failed !== progress.failed;
      latestProgress = progress;
      setMediaCacheStatus((current) => ({ ...current, ...progress, state: 'preparing' }));
      if (phaseChanged || downloadStarted || countChanged || Date.now() - lastRemoteProgressAt >= 30000) {
        lastRemoteProgressAt = Date.now();
        reportStatus({ ...progress, state: 'preparing', updatedAt: Date.now() });
      }
    }).then(async (result) => {
      if (cancelled) return;
      if ((!result.supported || result.failed > 0) && !isOnline && !alreadyActive) {
        const waitingStatus = {
          ...result,
          state: 'waiting',
          message: result.supported
            ? 'A troca da playlist aguarda conexão para baixar as mídias pendentes.'
            : 'O armazenamento offline não está disponível neste player; a playlist atual foi mantida.',
          lastSyncedAt: Date.now(),
        };
        setMediaCacheStatus(waitingStatus);
        reportStatus(waitingStatus);
        return;
      }

      if (!alreadyActive) {
        activePlaylistRef.current = playlist;
        setActivePlaylist(playlist);
      }
      await mediaCache.pruneToPlaylist(screenId, playlist);
      const status = await mediaCache.getStatus(screenId);
      const finalStatus = {
        ...result,
        ...status,
        state: result.supported ? (result.failed ? 'partial' : 'ready') : 'unsupported',
        message: !result.supported
          ? 'O cache não está disponível neste player; as mídias dependem da internet.'
          : result.failed ? 'Algumas mídias não foram armazenadas e podem depender da internet.' : undefined,
        lastSyncedAt: Date.now(),
      };
      setMediaCacheStatus(finalStatus);
      reportStatus(finalStatus);
    }).catch((error) => {
      console.warn('Sincronização do cache de mídia falhou:', error);
      if (!cancelled) {
        const failedStatus = { state: 'error', message: String(error?.message || error).slice(0, 180), lastSyncedAt: Date.now() };
        setMediaCacheStatus(failedStatus);
        reportStatus(failedStatus);
      }
    });
    return () => {
      cancelled = true;
      clearInterval(progressReporter);
    };
  }, [isPaired, screenId, playlist, playlistLoaded, isOnline]);

  // Heartbeat Mechanism
  useEffect(() => {
    if (!isPaired || !screenId || !isOnline) return;

    // Initial heartbeat
    syncService.updateHeartbeat(screenId);

    const interval = setInterval(() => {
      syncService.updateHeartbeat(screenId);
    }, 15000); // 15 seconds

    return () => clearInterval(interval);
  }, [isPaired, screenId, isOnline]);

  // Screen Wake Lock (Prevent Sleep - with TV safety)
  useEffect(() => {
    if (!isPaired) return;

    let wakeLock = null;

    const requestWakeLock = async () => {
      // 1. Try Capacitor KeepAwake
      try {
        await KeepAwake.keepOn();
        console.log('📱 Capacitor KeepAwake enabled');
      } catch (err) {
        console.log('Capacitor KeepAwake not available, falling back to Web API');
      }

      // 2. Try Browser WakeLock API
      if ('wakeLock' in navigator) {
        try {
          wakeLock = await navigator.wakeLock.request('screen');
          console.log('💻 Browser WakeLock enabled');
        } catch (err) {
          console.warn(`Fail to acquire wake lock: ${err.message}`);
        }
      }
    };

    requestWakeLock();

    // Re-request when tab becomes visible again
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !wakeLock) {
        requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      
      // Release Capacitor WakeLock
      KeepAwake.allowSleep().catch(() => {});
      
      // Release Browser WakeLock
      if (wakeLock) {
        wakeLock.release().then(() => {
          wakeLock = null;
          console.log('💤 Wake Lock released');
        });
      }
    };
  }, [isPaired]);

  const handleMediaChange = useCallback((id) => {
    if (!isPaired || !screenId) return;
    syncService.updateScreen(screenId, { currentPlayingId: id }).catch(e => console.warn('Erro ao atualizar status de mídia:', e));
  }, [isPaired, screenId]);

  const handlePlaybackError = useCallback((error) => {
    if (!isPaired || !screenId) return;
    syncService.updateScreen(screenId, { lastPlaybackError: error }).catch(e => console.warn('Erro ao registrar falha de reprodução:', e));
  }, [isPaired, screenId]);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(err => {
        console.warn(`Error: ${err.message}`);
      });
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
    }
  };

  if (loading) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-black">
        <div className="w-12 h-12 border-4 border-orange-500 border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div 
      className="absolute inset-0 bg-black overflow-hidden p-0 m-0 group"
      data-screen-size={screenSize.scaleClass}
      data-screen-diagonal={screenSize.diagonal}
      style={{ '--scale-factor': screenSize.scale }}
    >
      <div className="absolute top-0 left-0 right-0 p-4 z-50 flex justify-between items-center transition-opacity duration-500 opacity-0 group-hover:opacity-100">
        <div className="flex gap-2 text-white">
          {!isOnline && (
            <div className="bg-red-600 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-2">
              <WifiOff className="w-3 h-3" /> Offline
            </div>
          )}
          {(mediaCacheStatus.count > 0 || mediaCacheStatus.failed > 0) && (
            <div className="bg-emerald-700/90 px-3 py-1 rounded-full text-xs font-bold">
              Offline: {mediaCacheStatus.count} mídias · {Math.round(mediaCacheStatus.bytes / (1024 * 1024))} MB
              {mediaCacheStatus.failed > 0 ? ` · ${mediaCacheStatus.failed} falhas` : ''}
            </div>
          )}
          <div className="bg-white/10 backdrop-blur-md px-3 py-1 rounded-full text-[10px] font-bold text-white/50 uppercase border border-white/5">
            SCREEN ID: {screenId} ({screenSize.diagonal}")
          </div>
        </div>
        <button
          onClick={toggleFullscreen}
          className="p-2 bg-white/10 hover:bg-white/20 backdrop-blur-md rounded-full text-white transition-all border border-white/10"
        >
          <Maximize className="w-5 h-5" />
        </button>
      </div>

      {!isPaired ? (
        <PairingScreen onPair={handleManualPair} />
      ) : (
        <ErrorBoundary>
          <PlayerScreen playlist={activePlaylist} standbyOptions={standbyOptions} blockSchedules={blockSchedules} orientation={orientation} isMuted={isMuted} volume={volume} isPlaying={isPlaying} isStopped={isStopped} ticker={ticker} weatherLocation={weatherLocation} onMediaChange={handleMediaChange} onPlaybackError={handlePlaybackError} queueEnabled={queueEnabled} queueState={queueState} screenTransition={screenTransition} />
        </ErrorBoundary>
      )}
    </div>
  );
}

function AdminRoute({ children }) {
  const [isAuthenticated, setIsAuthenticated] = useState(sessionStorage.getItem('admin_auth') === 'true');
  if (!isAuthenticated) return <AdminLogin onLogin={setIsAuthenticated} />;
  return children;
}

function App() {
  return (
    <ErrorBoundary>
      <ScreenSizeProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<PlayerContainer />} />
            <Route path="/admin" element={<AdminRoute><AdminPanel /></AdminRoute>} />
            <Route path="/admin/pair" element={<AdminRoute><AdminPanel isPairing={true} /></AdminRoute>} />
            <Route path="/operador/:screenId" element={<OperatorPanel />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ScreenSizeProvider>
    </ErrorBoundary>
  );
}

export default App;
