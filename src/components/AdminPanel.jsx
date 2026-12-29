import React, { useState, useEffect, useMemo, useRef } from 'react';
import { syncService, DEFAULT_RSS_URL, DEFAULT_TICKER } from '../lib/syncService';
import { supabase } from '../lib/supabase'; // Certifique-se de que o caminho para o seu cliente Supabase está correto
import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import { Capacitor } from '@capacitor/core';
import { LayoutDashboard, LogOut, RefreshCw, Monitor, Loader2, Smartphone, Clock, Database, CheckCircle2, AlertTriangle, HardDrive, Wifi, WifiOff, Megaphone } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import AdminHeader from './AdminHeader';
import AddItemForm from './AddItemForm';
import PlaylistGrid from './PlaylistGrid';
import ScreenList from './ScreenList';

const getAdvertisementLabel = (item) => {
    if (item.adName?.trim()) return item.adName.trim();
    try {
        const filename = decodeURIComponent(new URL(item.url).pathname.split('/').pop() || '');
        const readableName = filename
            .replace(/^\d{10,}_/, '')
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim();
        if (readableName) return readableName;
    } catch {
        // Use the media type when the URL is not a valid absolute URL.
    }
    return item.type === 'video' ? 'Vídeo sem nome' : 'Imagem sem nome';
};

const AdminPanel = ({ isPairing = false }) => {
    const [screens, setScreens] = useState([]);
    const [selectedScreen, setSelectedScreen] = useState(null);
    const [playlist, setPlaylist] = useState([]);
    const [currentPlayingId, setCurrentPlayingId] = useState(null);
    const [newItem, setNewItem] = useState({ url: '', type: 'image', duration: 10, fitMode: 'cover', transition: 'default', block: '' });
    const [loading, setLoading] = useState(true);
    const [isSyncing, setIsSyncing] = useState(false);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [tickerText, setTickerText] = useState('');
    const [tickerSpeed, setTickerSpeed] = useState(25);
    const [tickerBgColor, setTickerBgColor] = useState('rgba(0, 0, 0, 0.8)');
    const [tickerTextColor, setTickerTextColor] = useState('text-white');
    const [tickerNewsMode, setTickerNewsMode] = useState('all');
    const [tickerShowLocalNews, setTickerShowLocalNews] = useState(true);
    const [tickerShowSports, setTickerShowSports] = useState(true);
    const [tickerStatus, setTickerStatus] = useState('');
    const [globalRssUrl, setGlobalRssUrl] = useState(DEFAULT_RSS_URL);
    const [standbyLogo, setStandbyLogo] = useState('');
    const [standbyBg, setStandbyBg] = useState('');
    const [uploadProgress, setUploadProgress] = useState(0);
    const [uploadStatusText, setUploadStatusText] = useState('');
    const [isUploadingStandby, setIsUploadingStandby] = useState({ logo: false, background: false });
    const [locationQuery, setLocationQuery] = useState('');
    const [weatherLocation, setWeatherLocation] = useState(null);

    const [isAddingScreen, setIsAddingScreen] = useState(isPairing);
    const [newScreenData, setNewScreenData] = useState({ id: '', name: '' });
    const [localSchedules, setLocalSchedules] = useState({});
    const [scheduleSaveStatus, setScheduleSaveStatus] = useState({});
    const [activeTab, setActiveTab] = useState('midias');
    const [hasAppliedGlobalDefaults, setHasAppliedGlobalDefaults] = useState(false);
    const scheduleTimeouts = useRef({});

    const uniqueBlocks = useMemo(() => {
        if (!playlist) return [];
        const blocks = playlist.map(item => item.block).filter(Boolean);
        return [...new Set(blocks)];
    }, [playlist]);

    // Handle Quick Pairing from URL
    useEffect(() => {
        if (isPairing) {
            const params = new URLSearchParams(window.location.search);
            const code = params.get('code');
            if (code) {
                setNewScreenData(prev => ({ ...prev, id: code }));
                setIsAddingScreen(true);
            }
        }
    }, [isPairing]);

    // 1. Real-time Screens List
    useEffect(() => {
        const unsubScreens = syncService.subscribeToScreens((data) => {
            setScreens(data);
            const lastId = localStorage.getItem('last_screen_id');
            if (data.length > 0) {
                setSelectedScreen(prev => {
                    const currentId = prev?.id || lastId;
                    const found = data.find(s => s.id === currentId);
                    return found || data[0];
                });
            } else {
                setSelectedScreen(null);
            }
            setLoading(false);
        });
        return () => unsubScreens();
    }, []);

    // 2. Real-time Playlist for Selected Screen
    useEffect(() => {
        if (!selectedScreen) return;
        localStorage.setItem('last_screen_id', selectedScreen.id);
        setIsSyncing(true);
        const unsubscribe = syncService.subscribeToScreen(selectedScreen.id, (data) => {
            if (data?.playlist) {
                setPlaylist(prev => JSON.stringify(prev) === JSON.stringify(data.playlist) ? prev : data.playlist);
            }
            if (data?.currentPlayingId !== undefined) {
                setCurrentPlayingId(data.currentPlayingId);
            } else {
                setCurrentPlayingId(null);
            }
            setIsSyncing(false);
        });
        return () => unsubscribe();
    }, [selectedScreen?.id]);

    // Mantém o estado local de agendamentos sincronizado e previne race conditions
    useEffect(() => {
        if (selectedScreen) {
            setLocalSchedules(selectedScreen.blockSchedules || {});
        }
    }, [selectedScreen?.blockSchedules, selectedScreen?.id]);

    useEffect(() => {
        if (!selectedScreen) {
            setTickerText('');
            setStandbyLogo('');
            setStandbyBg('');
            setGlobalRssUrl(DEFAULT_RSS_URL);
            setLocationQuery('');
            setWeatherLocation(null);
            return;
        }

        setTickerText(selectedScreen?.ticker?.text || DEFAULT_TICKER.text);
        setTickerSpeed(selectedScreen?.ticker?.speed !== undefined ? selectedScreen.ticker.speed : 25);
        setTickerBgColor(selectedScreen?.ticker?.bgColor || 'rgba(0, 0, 0, 0.8)');
        setTickerTextColor(selectedScreen?.ticker?.textColor || 'text-white');
        setTickerNewsMode(selectedScreen?.ticker?.newsMode || 'all');
        setTickerShowLocalNews(selectedScreen?.ticker?.showLocalNews !== false);
        setTickerShowSports(selectedScreen?.ticker?.showSports !== false);
        setStandbyLogo(selectedScreen?.standbyOptions?.logo || '');
        setStandbyBg(selectedScreen?.standbyOptions?.background || '');
        const newsItem = selectedScreen?.playlist?.find(item => item.type === 'news');
        setGlobalRssUrl(newsItem?.url || DEFAULT_RSS_URL);
        setLocationQuery(selectedScreen?.weatherLocation?.city || '');
        setWeatherLocation(selectedScreen?.weatherLocation || null);
    }, [selectedScreen?.id]);

    const handleAddScreen = async (e) => {
        e.preventDefault();
        if (!newScreenData.id || !newScreenData.name) return;
        try {
            await syncService.registerScreen(newScreenData.id, newScreenData.name);
            setNewScreenData({ id: '', name: '' });
            setIsAddingScreen(false);
        } catch (err) {
            alert("Erro ao adicionar.");
        }
    };

    const handleDeleteScreen = async (e, screenId) => {
        e.stopPropagation();
        if (!window.confirm('Excluir este totem?')) return;
        try {
            await syncService.deleteScreen(screenId);
            if (selectedScreen?.id === screenId) setSelectedScreen(null);
        } catch (err) {
            alert("Erro ao deletar.");
        }
    };

    const handleSelectScreen = (screen) => {
        setSelectedScreen(screen);
        setIsMobileMenuOpen(false);
    };

    const getYoutubeId = (url) => {
        if (!url) return null;
        const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=|live\/)([^#&?]*).*/;
        const match = String(url).match(regExp);
        return (match && match[2].length === 11) ? match[2] : null;
    };

    const isYoutubeLive = (url) => {
        if (!url) return false;
        return /youtube\.com\/live\/|[?&]live=1/.test(url);
    };

    const isVideoUrl = (url) => {
        if (!url) return false;
        const cleanUrl = url.split('?')[0].split('#')[0];
        return /\.(mp4|webm|ogg|ogv|mov|m4v|mkv|avi)$/i.test(cleanUrl);
    };

    const handleUrlChange = (url) => {
        const youtubeId = getYoutubeId(url);
        const isVideo = isVideoUrl(url);
        const isLive = isYoutubeLive(url);

        setNewItem(prev => {
            let nextType = prev.type;
            let nextDuration = prev.duration;

            if (youtubeId || isLive) {
                nextType = 'youtube';
                nextDuration = 0;
            } else if (isVideo) {
                nextType = 'video';
                nextDuration = 0;
            } else if (nextType === 'youtube' || nextType === 'video') {
                // Se apagou o video/youtube, volta pro padrao
                nextType = 'image';
                nextDuration = 10;
            }
            // Se já era news, web ou loterias, não faz fallback pra image a menos que detecte um video

            return {
                ...prev,
                url: url,
                type: nextType,
                duration: nextDuration
            };
        });
    };

    const isScreenOnline = (lastSeen) => {
        if (!lastSeen) return false;
        const now = Date.now();
        const diff = now - lastSeen;
        return diff < 40000; // Online if updated in last 40s
    };

    const getGoogleDriveId = (url) => {
        const patterns = [
            /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
            /drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/,
            /drive\.google\.com\/uc\?id=([a-zA-Z0-9_-]+)/
        ];

        for (const pattern of patterns) {
            const match = url.match(pattern);
            if (match && match[1]) {
                return match[1];
            }
        }

        return null;
    };

    const convertToDirectLink = (url) => {
        // Google Drive conversion
        if (url.includes('drive.google.com')) {
            const fileId = getGoogleDriveId(url);
            if (fileId) {
                return `https://docs.google.com/uc?export=download&id=${fileId}`;
            }
        }
        // Dropbox conversion
        if (url.includes('dropbox.com')) {
            return url.replace('www.dropbox.com', 'dl.dropboxusercontent.com').replace('?dl=0', '');
        }
        return url;
    };

    const handleFileUpload = async (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;

        setIsUploading(true);
        setUploadProgress(0);
        setUploadStatusText('Iniciando...');

        try {
            const newUploadedUrls = [];
            let currentProgress = 0;
            const progressStep = 100 / files.length;

            for (const file of files) {
                let fileToUpload = file;
                const fileNameBase = file.name.replace(/[^a-zA-Z0-9.]/g, '');
                let finalFileName = `${Date.now()}_${fileNameBase}`;

                if (file.type.startsWith('video/')) {
                    setUploadStatusText(`Comprimindo vídeo... (${file.name})`);
                    try {
                        const ffmpeg = new FFmpeg();
                        ffmpeg.on('progress', ({ progress }) => {
                            setUploadProgress(Math.round(currentProgress + (progress * progressStep * 0.9)));
                        });
                        
                        await ffmpeg.load({
                            coreURL: "/ffmpeg/ffmpeg-core.js",
                            wasmURL: "/ffmpeg/ffmpeg-core.wasm"
                        });
                        
                        const inputName = 'input_' + fileNameBase;
                        const outputName = 'output.mp4';
                        
                        await ffmpeg.writeFile(inputName, await fetchFile(file));
                        
                        const isMobile = Capacitor.isNativePlatform();
                        const scaleStr = isMobile ? 'scale=-2:480' : 'scale=-2:720';

                        // O preset ultrafast reduz o uso de cpu, útil para browser
                        await ffmpeg.exec([
                            '-i', inputName,
                            '-vf', scaleStr,
                            '-vcodec', 'libx264',
                            '-crf', '28',
                            '-preset', 'ultrafast',
                            '-acodec', 'aac',
                            '-b:a', '128k',
                            outputName
                        ]);
                        
                        const data = await ffmpeg.readFile(outputName);
                        fileToUpload = new File([data.buffer], finalFileName + '.mp4', { type: 'video/mp4' });
                        finalFileName = finalFileName + '.mp4';
                        
                        ffmpeg.terminate();
                    } catch (err) {
                        console.error('Erro ao comprimir vídeo', err);
                        alert(`Erro ao comprimir o vídeo ${file.name}. Enviando o original...`);
                    }
                }

                setUploadStatusText(`Enviando para a nuvem...`);
                const { data, error } = await supabase.storage
                    .from('medias')
                    .upload(finalFileName, fileToUpload, {
                        cacheControl: '31536000',
                        upsert: false
                    });

                if (error) throw error;

                const { data: publicUrlData } = supabase.storage.from('medias').getPublicUrl(finalFileName);
                newUploadedUrls.push(publicUrlData.publicUrl);
                
                currentProgress += progressStep;
                setUploadProgress(Math.round(currentProgress));
            }

            setUploadProgress(100);
            setUploadStatusText('Concluído!');

            if (newUploadedUrls.length === 1) {
                handleUrlChange(newUploadedUrls[0]);
            } else {
                if (!selectedScreen) {
                    alert("Mídias enviadas! Mas selecione um Totem para aplicá-las em lote.");
                    return;
                }
                setIsSyncing(true);
                const updatedPlaylist = [...playlist];
                
                newUploadedUrls.forEach((url, idx) => {
                    const isVideo = isVideoUrl(url);
                    const id = Date.now().toString() + Math.random().toString(36).substring(2, 9) + idx;
                    updatedPlaylist.push({
                        url,
                        type: isVideo ? 'video' : 'image',
                        duration: isVideo ? 0 : (newItem.duration || 10),
                        fitMode: newItem.fitMode || 'cover',
                        transition: newItem.transition || 'default',
                        block: newItem.block || 'Lote de Upload',
                        isActive: true,
                        id,
                        order: updatedPlaylist.length + 1
                    });
                });

                await syncService.updatePlaylist(selectedScreen.id, updatedPlaylist);
                alert(`${newUploadedUrls.length} mídias adicionadas em bloco com sucesso!`);
            }
        } catch (error) {
            console.error("Erro no upload:", error);
            alert("Erro ao enviar arquivo para o Supabase. Verifique se o bucket 'medias' é público e as políticas RLS.");
        } finally {
            setIsUploading(false);
            setTimeout(() => setUploadProgress(0), 1000);
            e.target.value = ''; // Limpa o input
        }
    };

    const handleStandbySave = async (field, value) => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const currentOptions = selectedScreen.standbyOptions || { logo: '', background: '' };
        try {
            await syncService.updateScreen(selectedScreen.id, { 
                standbyOptions: { ...currentOptions, [field]: value } 
            });
        } catch (err) {
            alert("Erro ao alterar as configurações de espera.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleStandbyImageUpload = async (e, field) => {
        const file = e.target.files?.[0];
        if (!file || !selectedScreen) return;

        setIsUploadingStandby(prev => ({ ...prev, [field]: true }));
        try {
            // Cria um nome de arquivo único para não sobrescrever
            const fileName = `standby_${field}_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9.]/g, '')}`;
            const { error } = await supabase.storage
                .from('medias')
                .upload(fileName, file, {
                    cacheControl: '31536000',
                    upsert: false
                });

            if (error) throw error;

            const { data: publicUrlData } = supabase.storage.from('medias').getPublicUrl(fileName);
            const newUrl = publicUrlData.publicUrl;
            
            if (field === 'logo') setStandbyLogo(newUrl);
            if (field === 'background') setStandbyBg(newUrl);
            
            await handleStandbySave(field, newUrl);
        } catch (error) {
            console.error(`Erro no upload de ${field}:`, error);
            alert(`Erro ao enviar a imagem de ${field}.`);
        } finally {
            setIsUploadingStandby(prev => ({ ...prev, [field]: false }));
            e.target.value = ''; // Limpa o input
        }
    };

    const handleToggleSound = async () => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const newIsMuted = selectedScreen.isMuted === false ? true : false;
        try {
            await syncService.updateScreen(selectedScreen.id, { isMuted: newIsMuted });
        } catch (err) {
            alert("Erro ao alterar o som.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleVolumeChange = async (newVolume) => {
        if (!selectedScreen) return;
        try {
            await syncService.updateScreen(selectedScreen.id, { volume: newVolume });
        } catch (err) {
            console.error("Erro ao alterar o volume:", err);
        }
    };

    const handleTogglePlayPause = async () => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const newIsPlaying = selectedScreen.isPlaying === false ? true : false;
        try {
            await syncService.updateScreen(selectedScreen.id, { isPlaying: newIsPlaying });
        } catch (err) {
            alert("Erro ao alterar reprodução.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleToggleStop = async () => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const newIsStopped = !selectedScreen.isStopped;
        try {
            await syncService.updateScreen(selectedScreen.id, { isStopped: newIsStopped });
        } catch (err) {
            alert("Erro ao alterar estado de parada.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleTickerToggle = async () => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const newIsActive = !(selectedScreen.ticker?.isActive);
        try {
            await syncService.updateScreen(selectedScreen.id, { 
                ticker: { ...selectedScreen.ticker, text: tickerText, isActive: newIsActive } 
            });
        } catch (err) {
            alert("Erro ao alterar letreiro.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleTickerTextSave = async (text) => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        try {
            await syncService.updateScreen(selectedScreen.id, { 
                ticker: { ...selectedScreen.ticker, text } 
            });
            setTickerStatus('Texto salvo');
            setTimeout(() => setTickerStatus(''), 2500);
        } catch (err) {
            alert("Erro ao alterar texto do letreiro.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleTickerSpeedSave = async (speedVal) => {
        if (!selectedScreen) return;
        const speed = parseInt(speedVal) || 25;
        setIsSyncing(true);
        try {
            await syncService.updateScreen(selectedScreen.id, { 
                ticker: { ...selectedScreen.ticker, speed } 
            });
            setTickerStatus('Velocidade salva');
            setTimeout(() => setTickerStatus(''), 2500);
        } catch (err) {
            alert("Erro ao alterar velocidade do letreiro.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleTickerColorsSave = async (bgColor, textColor) => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        try {
            await syncService.updateScreen(selectedScreen.id, { 
                ticker: { 
                    ...selectedScreen.ticker, 
                    bgColor: bgColor !== undefined ? bgColor : tickerBgColor,
                    textColor: textColor !== undefined ? textColor : tickerTextColor
                } 
            });
            setTickerStatus('Cores salvas');
            setTimeout(() => setTickerStatus(''), 2500);
        } catch (err) {
            alert("Erro ao alterar cores do letreiro.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleTickerOptionsSave = async (updates) => {
        if (!selectedScreen) return;
        try {
            await syncService.updateScreen(selectedScreen.id, { 
                ticker: { ...selectedScreen.ticker, ...updates } 
            });
            setTickerStatus('Opções salvas');
            setTimeout(() => setTickerStatus(''), 2500);
        } catch (error) {
            console.error("Erro ao salvar opções do letreiro:", error);
            setTickerStatus('Erro ao salvar');
        }
    };

    const handleSearchAndSaveLocation = async () => {
        if (!selectedScreen) return;
        if (!locationQuery) return alert("Por favor, digite uma cidade ou CEP.");
        
        setIsSyncing(true);
        try {
            let query = locationQuery;
            let cityName = query;
            const cepMatch = query.replace(/\D/g, ''); // Remove tudo que não for número
            
            if (cepMatch.length === 8) {
                const viaCepRes = await fetch(`https://viacep.com.br/ws/${cepMatch}/json/`);
                const viaCepData = await viaCepRes.json();
                if (!viaCepData.erro) {
                    cityName = viaCepData.localidade;
                    query = `${viaCepData.logradouro}, ${viaCepData.localidade}, ${viaCepData.uf}, Brasil`;
                }
            }

            const geoRes = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`);
            const geoData = await geoRes.json();

            if (geoData && geoData.length > 0) {
                // Pega o nome oficial formatado (ex: transforma "ananas" em "Ananás")
                const niceCityName = geoData[0].name || geoData[0].display_name.split(',')[0] || cityName;
                const finalCityName = cepMatch.length === 8 ? cityName : niceCityName;
                
                const newLocation = { city: finalCityName, lat: parseFloat(geoData[0].lat), lon: parseFloat(geoData[0].lon) };
                setWeatherLocation(newLocation);
                await syncService.updateScreen(selectedScreen.id, { weatherLocation: newLocation });
                alert("Localização do clima atualizada com sucesso!");
            } else { 
                alert("Localização não encontrada no mapa. Tente ser mais específico (ex: São Paulo, SP)."); 
            }
        } catch (e) { 
            console.error(e); 
            alert("Erro de conexão ao buscar a localização.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleClearLocation = async () => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        try {
            setWeatherLocation(null);
            setLocationQuery('');
            await syncService.updateScreen(selectedScreen.id, { weatherLocation: null });
        } catch(e) {
            console.error(e);
            alert("Erro ao limpar localização");
        } finally {
            setIsSyncing(false);
        }
    };


    const applyRssToAllScreens = async () => {
        if (!globalRssUrl) {
            alert('Digite a URL do RSS padrão antes de aplicar.');
            return;
        }

        setIsSyncing(true);
        try {
            for (const screen of screens) {
                const playlistToUpdate = Array.isArray(screen.playlist) ? [...screen.playlist] : [];
                const newsIndex = playlistToUpdate.findIndex(item => item.type === 'news');

                if (newsIndex > -1) {
                    playlistToUpdate[newsIndex] = {
                        ...playlistToUpdate[newsIndex],
                        url: globalRssUrl,
                        isActive: true
                    };
                } else {
                    const id = `rss-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
                    playlistToUpdate.push({
                        id,
                        type: 'news',
                        url: globalRssUrl,
                        duration: 20,
                        fitMode: 'cover',
                        isActive: true,
                        order: playlistToUpdate.length + 1
                    });
                }

                await syncService.updatePlaylist(screen.id, playlistToUpdate);
            }
            alert('RSS padrão aplicado a todas as telas.');
        } catch (err) {
            console.error('Erro ao aplicar RSS global:', err);
            alert('Erro ao aplicar o RSS padrão para todas as telas.');
        } finally {
            setIsSyncing(false);
        }
    };

    const updateScreenWithDefaults = async (screen) => {
        const playlist = Array.isArray(screen.playlist) ? [...screen.playlist] : [];
        const hasNews = playlist.some(item => item?.type === 'news');
        const hasTickerText = screen.ticker && typeof screen.ticker.text === 'string' && screen.ticker.text.trim() !== '';

        const updatedScreen = {};

        if (!hasNews) {
            updatedScreen.playlist = [
                ...playlist,
                {
                    id: `rss-default-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
                    type: 'news',
                    url: DEFAULT_RSS_URL,
                    duration: 20,
                    fitMode: 'cover',
                    isActive: true,
                    order: playlist.length + 1
                }
            ];
        }

        if (!hasTickerText) {
            updatedScreen.ticker = DEFAULT_TICKER;
        }

        if (Object.keys(updatedScreen).length > 0) {
            await syncService.updateScreen(screen.id, updatedScreen);
        }
    };

    const applyDefaultsToExistingScreens = async () => {
        if (hasAppliedGlobalDefaults || screens.length === 0) return;

        setIsSyncing(true);
        try {
            for (const screen of screens) {
                await updateScreenWithDefaults(screen);
            }
            setHasAppliedGlobalDefaults(true);
        } catch (err) {
            console.error('Erro ao aplicar defaults globais:', err);
        } finally {
            setIsSyncing(false);
        }
    };

    useEffect(() => {
        if (!loading && screens.length > 0 && !hasAppliedGlobalDefaults) {
            applyDefaultsToExistingScreens();
        }
    }, [loading, screens, hasAppliedGlobalDefaults]);

    const handleToggleOrientation = async () => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const newOrientation = selectedScreen.orientation === 'portrait' ? 'landscape' : 'portrait';
        try {
            await syncService.updateScreen(selectedScreen.id, { orientation: newOrientation });
        } catch (err) {
            alert("Erro ao alterar orientação.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleTransitionChange = async (newTransition) => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        try {
            await syncService.updateScreen(selectedScreen.id, { transition: newTransition });
        } catch (err) {
            alert("Erro ao alterar transição da tela.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleToggleQueue = async () => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const nextVal = !selectedScreen.queueEnabled;
        try {
            await syncService.updateScreen(selectedScreen.id, { queueEnabled: nextVal });
        } catch (err) {
            alert("Erro ao alterar módulo de fila.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleScheduleChange = (blockName, field, value) => {
        if (!selectedScreen) return;
        
        setLocalSchedules(prev => {
            const currentBlock = prev[blockName] || { startTime: '', endTime: '' };
            const newSchedules = {
                ...prev,
                [blockName]: { ...currentBlock, [field]: value }
            };
            
            syncService.updateScreen(selectedScreen.id, { blockSchedules: newSchedules }).then(() => {
                setScheduleSaveStatus(s => ({ ...s, [blockName]: 'Salvo!' }));
                if (scheduleTimeouts.current[blockName]) {
                    clearTimeout(scheduleTimeouts.current[blockName]);
                }
                scheduleTimeouts.current[blockName] = setTimeout(() => {
                    setScheduleSaveStatus(s => ({ ...s, [blockName]: null }));
                }, 3000);
            }).catch(() => alert("Erro ao salvar agendamento."));
            
            return newSchedules;
        });
    };

    const handleForceReload = async () => {
        if (!selectedScreen) return;
        if (!window.confirm(`Deseja forçar a atualização da tela "${selectedScreen.name}"? Isso fará a página recarregar lá no totem.`)) return;

        setIsSyncing(true);
        try {
            await syncService.sendReloadCommand(selectedScreen.id);
            alert("Comando enviado! O totem deve recarregar em instantes.");
        } catch (err) {
            alert("Erro ao enviar comando.");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleClearCache = async () => {
        if (!selectedScreen) return;
        if (!window.confirm(`Deseja limpar o cache de mídias da tela "${selectedScreen.name}"? Isso apagará os vídeos e imagens baixados e forçará o Totem a recarregar tudo.`)) return;

        setIsSyncing(true);
        try {
            await syncService.updateScreen(selectedScreen.id, { 
                command: { type: 'CLEAR_CACHE', timestamp: Date.now() } 
            });
        } catch (err) {
            alert("Erro ao enviar comando de limpeza.");
        } finally {
            setIsSyncing(false);
        }
    };

    const addItem = async (e) => {
        e.preventDefault();
        if (!newItem.url || !selectedScreen) return;
        setIsSyncing(true);

        const youtubeId = newItem.type === 'loterias' ? null : getYoutubeId(newItem.url);
        const finalUrl = newItem.type === 'loterias' ? newItem.url : convertToDirectLink(newItem.url);
        let finalType = newItem.type;
        let finalDuration = newItem.duration;

        if (newItem.type !== 'loterias') {
            if (youtubeId) {
                finalType = 'youtube';
                // Auto-detect: if type was image (default), reset duration to 0 so it plays fully
                if (newItem.type === 'image') {
                    finalDuration = 0;
                }
            } else if (isVideoUrl(finalUrl)) {
                finalType = 'video';
                // Auto-detect: if type was image (default), reset duration to 0 so it plays fully
                if (newItem.type === 'image') {
                    finalDuration = 0;
                }
            }
        }

        const id = Date.now().toString() + Math.random().toString(36).substring(2, 9);
        const updatedPlaylist = [
            ...playlist, 
            { 
                ...newItem, 
                url: finalUrl, 
                type: finalType, 
                duration: finalDuration, 
                block: newItem.block || '',
                isActive: true,
                id, 
                order: playlist.length + 1 
            }
        ];

        try {
            await syncService.updatePlaylist(selectedScreen.id, updatedPlaylist);
            setNewItem(prev => ({ url: '', type: 'image', duration: 10, fitMode: 'cover', transition: 'default', block: prev.block || '' }));
        } catch (err) {
            console.error("Erro ao adicionar item:", err);
            alert("Erro ao salvar no Firebase.");
        } finally {
            setIsSyncing(false);
        }
    };

    const deleteItem = async (id) => {
        if (!selectedScreen) return;
        setIsSyncing(true);
        const updatedPlaylist = playlist.filter(item => item.id !== id);
        await syncService.updatePlaylist(selectedScreen.id, updatedPlaylist);
        setIsSyncing(false); // Make sure to turn off syncing indicator
    };

    const broadcastItem = async (e) => {
        e.preventDefault();
        if (!newItem.url || screens.length === 0) return;
        
        if (!window.confirm(`Deseja adicionar esta mídia na playlist de TODOS os ${screens.length} totens simultaneamente?`)) return;

        setIsSyncing(true);

        const youtubeId = newItem.type === 'loterias' ? null : getYoutubeId(newItem.url);
        const finalUrl = newItem.type === 'loterias' ? newItem.url : convertToDirectLink(newItem.url);
        let finalType = newItem.type;
        let finalDuration = newItem.duration;

        if (newItem.type !== 'loterias') {
            if (youtubeId) {
                finalType = 'youtube';
                if (newItem.type === 'image') finalDuration = 0;
            } else if (isVideoUrl(finalUrl)) {
                finalType = 'video';
                if (newItem.type === 'image') finalDuration = 0;
            }
        }

        try {
            // Processa um totem por vez para garantir a leitura correta de cada playlist
            for (const screen of screens) {
                const currentPlaylist = await new Promise((resolve) => {
                    if (screen.id === selectedScreen?.id) {
                        resolve(playlist);
                    } else {
                        // Puxa rapidamente a playlist daquela tela específica e desinscreve
                        let unsubscribe;
                        unsubscribe = syncService.subscribeToScreen(screen.id, (data) => {
                            if (typeof unsubscribe === 'function') unsubscribe();
                            else setTimeout(() => unsubscribe && unsubscribe(), 50);
                            resolve(data?.playlist || []);
                        });
                    }
                });

                const id = Date.now().toString() + Math.random().toString(36).substring(2, 9);
                const updatedPlaylist = [...currentPlaylist, { ...newItem, url: finalUrl, type: finalType, duration: finalDuration, block: newItem.block || '', isActive: true, id, order: currentPlaylist.length + 1 }];

                await syncService.updatePlaylist(screen.id, updatedPlaylist);
            }

            setNewItem(prev => ({ url: '', type: 'image', duration: 10, fitMode: 'cover', transition: 'default', block: prev.block || '' }));
            alert("Sucesso! A Live/Mídia foi adicionada em todos os totens.");
        } catch (err) {
            console.error("Erro ao transmitir para todos:", err);
            alert("Ocorreu um erro ao tentar enviar para todos os totens.");
        } finally {
            setIsSyncing(false);
        }
    };

    const moveItem = async (index, direction) => {
        if (!selectedScreen) return;
        setIsSyncing(true);

        const newPlaylist = [...playlist];
        const newIndex = index + direction;

        if (newIndex < 0 || newIndex >= newPlaylist.length) {
            setIsSyncing(false);
            return;
        }

        // Troca os itens de posição
        const temp = newPlaylist[newIndex];
        newPlaylist[newIndex] = newPlaylist[index];
        newPlaylist[index] = temp;

        // Opcional: Atualiza a propriedade "order" de cada um
        const updatedPlaylist = newPlaylist.map((item, idx) => ({ ...item, order: idx + 1 }));
        setPlaylist(updatedPlaylist); // Atualização visual imediata

        try {
            await syncService.updatePlaylist(selectedScreen.id, updatedPlaylist);
        } catch (err) {
            alert("Erro ao reordenar a playlist.");
        } finally {
            setIsSyncing(false);
        }
    };

    const toggleItemActive = async (id, currentIsActive) => {
        const newStatus = currentIsActive === false ? true : false;
        await updateItem(id, { isActive: newStatus });
    };

    const updateItem = async (id, updatedProps) => {
        if (!selectedScreen) return;
        
        const updatedPlaylist = playlist.map(item => 
            item.id === id ? { ...item, ...updatedProps } : item
        );
        setPlaylist(updatedPlaylist);
        
        // This is a quick background update, so no need for global isSyncing spinner
        await syncService.updatePlaylist(selectedScreen.id, updatedPlaylist);
    };

    const updateAdvertisement = (item, patch) => {
        const currentSchedule = item.adSchedule || { startTime: '', endTime: '', days: [0, 1, 2, 3, 4, 5, 6] };
        return updateItem(item.id, {
            ...patch,
            adSchedule: { ...currentSchedule, ...(patch.adSchedule || {}) }
        });
    };

    const handleClearPlaylist = async () => {
        if (!selectedScreen) return;
        if (!window.confirm('Tem certeza?')) return;
        setIsSyncing(true);
        await syncService.updatePlaylist(selectedScreen.id, []);
        setIsSyncing(false);
    };

    const handleLogout = () => {
        sessionStorage.removeItem('admin_auth');
        window.location.reload();
    };

    if (loading) return (
        <div className="h-screen w-screen flex items-center justify-center bg-slate-50">
            <Loader2 className="w-8 h-8 text-orange-500 animate-spin" />
        </div>
    );

    return (
        <div className="h-screen bg-slate-50 text-zinc-900 flex flex-col md:flex-row font-sans selection:bg-orange-500 selection:text-white overflow-hidden">
            {/* Mobile Header */}
            <div className="md:hidden flex items-center justify-between p-4 bg-slate-50/80 border-b border-slate-200 backdrop-blur-xl shrink-0 z-40">
                <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-orange-500 rounded-lg flex items-center justify-center">
                        <LayoutDashboard className="w-5 h-5 text-white" />
                    </div>
                    <span className="font-black text-lg">Totem Cloud</span>
                </div>
                <button
                    onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                    className="p-3 bg-white shadow-sm rounded-xl text-orange-500 active:scale-95 border border-slate-300"
                >
                    <RefreshCw className={`w-6 h-6 ${isSyncing ? 'animate-spin' : ''}`} />
                </button>
            </div>

            {/* Sidebar Overlay */}
            <AnimatePresence>
                {isMobileMenuOpen && (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                        onClick={() => setIsMobileMenuOpen(false)}
                        className="md:hidden fixed inset-0 bg-slate-200/80 backdrop-blur-sm z-40"
                    />
                )}
            </AnimatePresence>

            <ScreenList
                screens={screens}
                selectedScreen={selectedScreen}
                handleSelectScreen={handleSelectScreen}
                isScreenOnline={isScreenOnline}
                handleDeleteScreen={handleDeleteScreen}
                isAddingScreen={isAddingScreen}
                setIsAddingScreen={setIsAddingScreen}
                newScreenData={newScreenData}
                setNewScreenData={setNewScreenData}
                handleAddScreen={handleAddScreen}
                handleLogout={handleLogout}
                isMobileMenuOpen={isMobileMenuOpen}
            />

            {/* Main Content */}
            <main className="flex-1 overflow-y-auto relative">
                {selectedScreen ? (
                    <div className="p-6 md:p-12 max-w-6xl 2xl:max-w-7xl mx-auto pb-32">
                        <AdminHeader
                            selectedScreen={selectedScreen}
                            isScreenOnline={isScreenOnline}
                            handleForceReload={handleForceReload}
                            handleClearCache={handleClearCache}
                            handleToggleOrientation={handleToggleOrientation}
                            handleToggleSound={handleToggleSound}
                            handleVolumeChange={handleVolumeChange}
                            handleTogglePlayPause={handleTogglePlayPause}
                            handleToggleStop={handleToggleStop}
                            handleTransitionChange={handleTransitionChange}
                            isSyncing={isSyncing}
                        />

                        {/* Menu de Navegação por Abas */}
                        <nav className="flex flex-wrap gap-2 bg-white border border-slate-200 p-2 rounded-2xl mb-8 shadow-sm" aria-label="Seções do painel">
                            {[
                                { id: 'midias', label: 'Mídias & Playlist' },
                                { id: 'comerciais', label: 'Comerciais & Blocos' },
                                { id: 'letreiro', label: 'Letreiro & Clima' },
                                { id: 'sistema', label: 'Senhas & Cache' },
                            ].map(tab => {
                                const isActive = activeTab === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setActiveTab(tab.id)}
                                        className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${
                                            isActive
                                                ? 'bg-orange-500 text-white shadow-sm'
                                                : 'text-slate-600 hover:bg-slate-100 hover:text-zinc-900'
                                        }`}
                                    >
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </nav>

                        {activeTab === 'sistema' && (() => {
                            const cache = selectedScreen.mediaCache || {};
                            const online = isScreenOnline(selectedScreen.lastSeen);
                            const progressTotal = cache.total || 0;
                            const progressDone = (cache.completed || 0) + (cache.failed || 0);
                            const progressPercent = progressTotal ? Math.min(100, Math.round((progressDone / progressTotal) * 100)) : 0;
                            const stateLabel = {
                                preparing: 'Preparando playlist nova',
                                syncing: 'Sincronizando mídias',
                                waiting: 'Aguardando conexão',
                                ready: 'Cache atualizado',
                                partial: 'Cache com falhas',
                                error: 'Erro ao sincronizar',
                                unsupported: 'Cache indisponível',
                            }[cache.state] || 'Aguardando status do player';
                            const lastSyncTime = cache.lastSyncedAt || cache.updatedAt || cache.startedAt;
                            const lastSync = lastSyncTime ? new Date(lastSyncTime).toLocaleString() : 'Ainda não informado';

                            return (
                                <section className="bg-white border border-slate-200 rounded-3xl p-6 lg:p-8 mb-8 shadow-sm" aria-label="Saúde do cache de mídia">
                                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                                        <div className="flex items-start gap-3">
                                            <div className="w-11 h-11 rounded-2xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                                                <Database className="w-5 h-5" />
                                            </div>
                                            <div>
                                                <h2 className="text-lg font-black">Cache de mídia</h2>
                                                <p className="text-sm text-slate-500 mt-1">Imagens ficam no cache local; vídeos tocam direto pela internet.</p>
                                            </div>
                                        </div>
                                        <div className={`inline-flex items-center gap-2 self-start px-3 py-1.5 rounded-full text-xs font-bold ${online ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                            {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                                            {online ? 'Player conectado' : 'Player sem conexão'}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-6">
                                        <div className="rounded-2xl bg-slate-50 p-4">
                                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Estado</div>
                                            <div className="flex items-center gap-2 mt-2 font-bold text-sm">
                                                {cache.state === 'ready' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : cache.failed ? <AlertTriangle className="w-4 h-4 text-amber-600" /> : <Database className="w-4 h-4 text-slate-400" />}
                                                {stateLabel}
                                            </div>
                                        </div>
                                        <div className="rounded-2xl bg-slate-50 p-4">
                                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Mídias locais</div>
                                            <div className="mt-2 font-black text-xl">{cache.count ?? cache.cachedCount ?? '—'}</div>
                                        </div>
                                        <div className="rounded-2xl bg-slate-50 p-4">
                                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Espaço usado</div>
                                            <div className="flex items-center gap-2 mt-2 font-black text-xl"><HardDrive className="w-4 h-4 text-slate-400" />{cache.bytes !== undefined || cache.cachedBytes !== undefined ? `${((cache.bytes ?? cache.cachedBytes) / (1024 * 1024)).toFixed(1)} MB` : '—'}</div>
                                        </div>
                                        <div className="rounded-2xl bg-slate-50 p-4">
                                            <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Último sincronismo</div>
                                            <div className="flex items-center gap-2 mt-2 font-bold text-xs min-w-0"><Clock className="w-4 h-4 text-slate-400 shrink-0" /><span className="truncate">{lastSync}</span></div>
                                        </div>
                                    </div>

                                    <div className={`mt-5 min-h-[58px] flex flex-col justify-center transition-opacity duration-300 ${['preparing', 'syncing', 'waiting'].includes(cache.state) ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
                                        <div className="flex justify-between text-xs font-bold text-slate-500 mb-2">
                                            <span>{cache.state === 'waiting' ? 'A playlist atual continua em exibição' : 'Download das imagens da playlist'}</span>
                                            <span>{progressTotal ? `${progressDone} de ${progressTotal}` : cache.state === 'waiting' ? 'Pausado' : 'Preparando'}</span>
                                        </div>
                                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full transition-all duration-300 ${cache.state === 'waiting' ? 'bg-amber-500' : 'bg-orange-500'}`} style={{ width: `${progressPercent}%` }} /></div>
                                        <p className="text-[11px] text-slate-400 mt-2 truncate" title={cache.active?.join(', ') || ''}>
                                            {cache.active?.length > 0
                                                ? `Baixando: ${cache.active.map(media => media.split('/').pop()).join(' · ')}`
                                                : cache.state === 'preparing'
                                                    ? (cache.phase === 'checking' ? 'Consultando o armazenamento local...' : cache.phase === 'downloading' ? (progressTotal ? 'Preparando os downloads...' : 'Arquivos locais conferidos; finalizando...') : 'Conferindo os arquivos armazenados...')
                                                    : '\u00A0'}
                                        </p>
                                    </div>

                                    {cache.message && ['error', 'unsupported', 'waiting', 'partial'].includes(cache.state) && (
                                        <p className="mt-4 text-sm text-red-700 bg-red-50 rounded-xl px-4 py-3">{cache.message}</p>
                                    )}
                                    {selectedScreen.lastPlaybackError && (
                                        <div className="mt-4 text-xs text-red-800 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
                                            <span className="font-black">Última falha de vídeo:</span> {selectedScreen.lastPlaybackError.media} · código {selectedScreen.lastPlaybackError.code ?? 'indisponível'} · {selectedScreen.lastPlaybackError.message}
                                        </div>
                                    )}
                                    {cache.errors?.length > 0 && (
                                        <div className="mt-5 border-t border-slate-100 pt-4">
                                            <h3 className="text-xs font-black uppercase tracking-wider text-amber-700 mb-2">Falhas de download</h3>
                                            <ul className="space-y-2">
                                                {cache.errors.slice(0, 5).map((error, index) => (
                                                    <li key={`${error.media}-${index}`} className="text-xs text-slate-600 break-all"><span className="font-bold">{error.media}:</span> {error.message}</li>
                                                ))}
                                            </ul>
                                        </div>
                                    )}
                                    {!cache.state && <p className="mt-4 text-xs text-slate-400">O status aparece quando o player estiver conectado e publicar a primeira sincronização.</p>}
                                </section>
                            );
                        })()}

                        {activeTab === 'midias' && (
                        <>
                        <AddItemForm
                            newItem={newItem}
                            setNewItem={setNewItem}
                            handleUrlChange={handleUrlChange}
                            handleFileUpload={handleFileUpload}
                            isUploading={isUploading}
                            uploadProgress={uploadProgress}
                            uploadStatusText={uploadStatusText}
                            addItem={addItem}
                            broadcastItem={broadcastItem}
                            isSyncing={isSyncing}
                        />

                        {/* Standby Customization Control */}
                        <div className="bg-white border border-slate-200 p-6 lg:p-8 rounded-3xl shadow-2xl mb-12 flex flex-col lg:flex-row gap-6 items-center">
                            <div className="flex-1 w-full space-y-4">
                                <div>
                                    <label className="block text-[10px] font-black text-zinc-500 uppercase mb-2 ml-1 tracking-[0.2em]">URL da Logo (Tela de Espera)</label>
                                    <div className="flex gap-2">
                                        <input 
                                            type="text" 
                                            value={standbyLogo}
                                            onChange={(e) => setStandbyLogo(e.target.value)}
                                            onBlur={() => handleStandbySave('logo', standbyLogo)}
                                            placeholder="Cole a URL ou faça upload..."
                                            className="flex-1 min-w-0 bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-medium text-sm"
                                        />
                                        <div className="shrink-0 flex">
                                            <input type="file" id="logo-upload" accept="image/*" className="hidden" onChange={(e) => handleStandbyImageUpload(e, 'logo')} disabled={isUploadingStandby.logo} />
                                            <label htmlFor="logo-upload" className={`cursor-pointer flex items-center justify-center px-4 py-4 rounded-2xl font-black uppercase tracking-widest transition-all text-[10px] border ${isUploadingStandby.logo ? 'bg-white shadow-sm border-slate-300 text-zinc-500' : 'bg-white hover:bg-slate-100 border-slate-300 text-zinc-900 shadow-xl hover:scale-105 active:scale-95'}`}>
                                                {isUploadingStandby.logo ? <Loader2 className="w-4 h-4 animate-spin" /> : '📁 Upload'}
                                            </label>
                                        </div>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black text-zinc-500 uppercase mb-2 ml-1 tracking-[0.2em]">URL do Background (Tela de Espera)</label>
                                    <div className="flex gap-2">
                                        <input 
                                            type="text" 
                                            value={standbyBg}
                                            onChange={(e) => setStandbyBg(e.target.value)}
                                            onBlur={() => handleStandbySave('background', standbyBg)}
                                            placeholder="Cole a URL ou faça upload..."
                                            className="flex-1 min-w-0 bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-medium text-sm"
                                        />
                                        <div className="shrink-0 flex">
                                            <input type="file" id="bg-upload" accept="image/*" className="hidden" onChange={(e) => handleStandbyImageUpload(e, 'background')} disabled={isUploadingStandby.background} />
                                            <label htmlFor="bg-upload" className={`cursor-pointer flex items-center justify-center px-4 py-4 rounded-2xl font-black uppercase tracking-widest transition-all text-[10px] border ${isUploadingStandby.background ? 'bg-white shadow-sm border-slate-300 text-zinc-500' : 'bg-white hover:bg-slate-100 border-slate-300 text-zinc-900 shadow-xl hover:scale-105 active:scale-95'}`}>
                                                {isUploadingStandby.background ? <Loader2 className="w-4 h-4 animate-spin" /> : '📁 Upload'}
                                            </label>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="shrink-0 w-full lg:w-48 flex items-center justify-center p-4 bg-white shadow-sm rounded-2xl border border-slate-300 h-full min-h-30">
                                {standbyLogo ? <img src={standbyLogo} alt="Logo" className="max-h-20 object-contain drop-shadow-lg" /> : <span className="text-4xl opacity-50 drop-shadow-lg">📺</span>}
                            </div>
                        </div>
                        </>
                        )}

                        {activeTab === 'letreiro' && (
                        <>
                        {/* Ticker Control */}
                        <div className="bg-white border border-slate-200 p-6 lg:p-8 rounded-3xl shadow-2xl mb-12 flex flex-col lg:flex-row gap-6 items-center">
                            <div className="flex-1 w-full">
                                <label className="block text-[10px] font-black text-zinc-500 uppercase mb-3 ml-1 tracking-[0.2em]">Letreiro / Ticker (Rodapé)</label>
                                <input 
                                    type="text" 
                                    value={tickerText}
                                    onChange={(e) => setTickerText(e.target.value)}
                                    onBlur={() => handleTickerTextSave(tickerText)}
                                    onKeyDown={(e) => { if (e.key === 'Enter') handleTickerTextSave(tickerText); }}
                                    placeholder="Digite recados. Use {{hora}} ou {{data}} para exibir tempo real..."
                                    className="w-full bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-medium text-sm"
                                />
                                <p className="text-[10px] text-zinc-500 mt-2 ml-1">Dica: A Hora, Clima e Cotação do Dólar são adicionados automaticamente ao final do letreiro.</p>
                                
                                <div className="mt-4 flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                                    <div className="flex-1 w-full">
                                        <label className="block text-[10px] font-black text-zinc-500 uppercase mb-2 ml-1 tracking-[0.2em]">Velocidade do Letreiro (Tempo de Rolagem)</label>
                                        <div className="flex items-center gap-3">
                                            <input 
                                                type="range" 
                                                min="10" 
                                                max="60" 
                                                value={tickerSpeed}
                                                onChange={(e) => setTickerSpeed(parseInt(e.target.value))}
                                                onMouseUp={() => handleTickerSpeedSave(tickerSpeed)}
                                                onTouchEnd={() => handleTickerSpeedSave(tickerSpeed)}
                                                className="flex-1 accent-orange-500 h-2 bg-white shadow-sm rounded-lg appearance-none cursor-pointer"
                                            />
                                            <span className="text-xs font-mono font-bold bg-white shadow-sm px-3 py-1.5 rounded-lg text-zinc-900 border border-slate-200 w-16 text-center">
                                                {tickerSpeed}s
                                            </span>
                                        </div>
                                        <p className="text-[9px] text-zinc-500 mt-1 ml-1">
                                            Menos segundos = Mais rápido. Mais segundos = Mais lento. (Padrão: 25s)
                                        </p>
                                    </div>
                                </div>

                                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-200 pt-4">
                                    <div>
                                        <label className="block text-[10px] font-black text-zinc-500 uppercase mb-2 ml-1 tracking-[0.2em]">Fundo do Letreiro</label>
                                        <select 
                                            value={tickerBgColor} 
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setTickerBgColor(val);
                                                handleTickerColorsSave(val, tickerTextColor);
                                            }}
                                            className="w-full bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-semibold text-sm cursor-pointer appearance-none"
                                        >
                                            <option value="rgba(0, 0, 0, 0.8)">🖤 Preto Escuro (Padrão)</option>
                                            <option value="rgba(15, 23, 42, 0.9)">💙 Azul Escuro Slate</option>
                                            <option value="rgba(22, 101, 52, 0.9)">💚 Verde Caixa / Loterias</option>
                                            <option value="rgba(153, 27, 27, 0.9)">❤️ Vermelho Alerta</option>
                                            <option value="rgba(234, 88, 12, 0.9)">🧡 Laranja Vibrante</option>
                                            <option value="rgba(88, 28, 135, 0.9)">💜 Roxo Moderno</option>
                                            <option value="rgba(255, 255, 255, 0.95)">🤍 Branco Clean</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-zinc-500 uppercase mb-2 ml-1 tracking-[0.2em]">Cor do Texto</label>
                                        <select 
                                            value={tickerTextColor} 
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setTickerTextColor(val);
                                                handleTickerColorsSave(tickerBgColor, val);
                                            }}
                                            className="w-full bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-semibold text-sm cursor-pointer appearance-none"
                                        >
                                            <option value="#ffffff">🤍 Branco (Padrão)</option>
                                            <option value="#facc15">💛 Amarelo Contraste</option>
                                            <option value="#18181b">🖤 Preto Slate</option>
                                            <option value="#34d399">💚 Verde Neon</option>
                                            <option value="#f87171">❤️ Vermelho Neon</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="mt-6 border-t border-slate-200 pt-4">
                                    <label className="block text-[10px] font-black text-zinc-500 uppercase mb-3 ml-1 tracking-[0.2em]">Modo de Exibição das Notícias</label>
                                    <div className="flex flex-col sm:flex-row gap-6 items-start sm:items-center">
                                        <select 
                                            value={tickerNewsMode} 
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setTickerNewsMode(val);
                                                handleTickerOptionsSave({ newsMode: val });
                                            }}
                                            className="flex-1 w-full bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-semibold text-sm cursor-pointer appearance-none"
                                        >
                                            <option value="all">📰 Todas Juntas (Linha contínua)</option>
                                            <option value="categories">🔄 Alternar por Categoria</option>
                                            <option value="single">🎯 Manchete por Manchete (Uma por vez isolada)</option>
                                        </select>

                                        <div className="flex items-center gap-6 p-4 bg-slate-100 rounded-2xl border border-slate-200 w-full sm:w-auto">
                                            <label className="flex items-center gap-2 cursor-pointer group">
                                                <input 
                                                    type="checkbox" 
                                                    checked={tickerShowLocalNews}
                                                    onChange={(e) => {
                                                        const val = e.target.checked;
                                                        setTickerShowLocalNews(val);
                                                        handleTickerOptionsSave({ showLocalNews: val });
                                                    }}
                                                    className="w-5 h-5 accent-orange-500 rounded bg-white shadow-sm border-slate-300 cursor-pointer"
                                                />
                                                <span className="text-xs font-bold text-zinc-600 group-hover:text-zinc-900 transition-colors">Notícias Ananás</span>
                                            </label>
                                            
                                            <label className="flex items-center gap-2 cursor-pointer group">
                                                <input 
                                                    type="checkbox" 
                                                    checked={tickerShowSports}
                                                    onChange={(e) => {
                                                        const val = e.target.checked;
                                                        setTickerShowSports(val);
                                                        handleTickerOptionsSave({ showSports: val });
                                                    }}
                                                    className="w-5 h-5 accent-orange-500 rounded bg-white shadow-sm border-slate-300 cursor-pointer"
                                                />
                                                <span className="text-xs font-bold text-zinc-600 group-hover:text-zinc-900 transition-colors">GE Esportes</span>
                                            </label>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="shrink-0 w-full lg:w-auto flex flex-col gap-2 items-end">
                                {tickerStatus && (
                                    <span className="text-green-400 text-[11px] font-bold uppercase tracking-[0.2em] pb-1">
                                        {tickerStatus}
                                    </span>
                                )}
                                <button
                                    onClick={handleTickerToggle}
                                    className={`w-full lg:w-auto px-8 py-4 rounded-2xl font-black uppercase tracking-widest transition-all text-xs border ${
                                        selectedScreen.ticker?.isActive 
                                            ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20 hover:bg-emerald-500/20' 
                                            : 'bg-white shadow-sm border-slate-300 text-zinc-500 hover:bg-slate-100 hover:text-zinc-900'
                                    }`}
                                >
                                    {selectedScreen.ticker?.isActive ? '✅ Letreiro Ativo' : '❌ Letreiro Inativo'}
                                </button>
                            </div>
                        </div>

                        {/* Configurações de Localização (Clima) */}
                        <div className="bg-white border border-slate-200 p-6 lg:p-8 rounded-3xl shadow-2xl mb-12 flex flex-col lg:flex-row gap-6 items-center">
                            <div className="flex-1 w-full">
                                <label className="block text-[10px] font-black text-zinc-500 uppercase mb-3 ml-1 tracking-[0.2em]">Localização Fixa para o Clima (Opcional)</label>
                                <div className="flex gap-2">
                                    <input 
                                        type="text" 
                                        value={locationQuery}
                                        onChange={(e) => setLocationQuery(e.target.value)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') handleSearchAndSaveLocation(); }}
                                        placeholder="Digite a Cidade ou CEP (Ex: São Paulo, SP ou 01000-000)..."
                                        className="flex-1 min-w-0 bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-medium text-sm"
                                    />
                                    <button
                                        onClick={handleSearchAndSaveLocation}
                                        disabled={isSyncing}
                                        className="px-6 py-4 bg-orange-500 text-white rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-orange-600 transition-all disabled:opacity-50"
                                    >
                                        Buscar
                                    </button>
                                    {weatherLocation && (
                                        <button
                                            onClick={handleClearLocation}
                                            disabled={isSyncing}
                                            className="px-6 py-4 bg-red-500/10 text-red-500 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-red-500/20 transition-all disabled:opacity-50"
                                        >
                                            Limpar
                                        </button>
                                    )}
                                </div>
                                {weatherLocation ? (
                                    <div className="flex flex-wrap gap-4 mt-3 ml-1 opacity-70">
                                        <div className="bg-white rounded-lg px-3 py-1.5 text-xs text-emerald-400 font-mono shadow-inner"><strong>Cidade:</strong> {weatherLocation.city}</div>
                                        <div className="bg-white rounded-lg px-3 py-1.5 text-xs text-emerald-400 font-mono shadow-inner"><strong>Lat:</strong> {weatherLocation.lat}</div>
                                        <div className="bg-white rounded-lg px-3 py-1.5 text-xs text-emerald-400 font-mono shadow-inner"><strong>Lon:</strong> {weatherLocation.lon}</div>
                                    </div>
                                ) : (
                                    <p className="text-[10px] text-zinc-500 mt-2 ml-1">Se não definido, o totem tentará usar o GPS ou IP para descobrir onde está.</p>
                                )}
                            </div>
                        </div>
                        </>
                        )}

                        {activeTab === 'sistema' && (
                        <>
                        {/* Módulo de Fila de Atendimento */}
                        <div className="bg-white border border-slate-200 p-6 lg:p-8 rounded-3xl shadow-2xl mb-12">
                            <div className="flex flex-col lg:flex-row gap-6 items-center justify-between">
                                <div className="flex-1 w-full">
                                    <h3 className="text-base font-black text-zinc-900 mb-1">Módulo de Fila de Atendimento</h3>
                                    <p className="text-xs text-zinc-500 mb-4">
                                        Habilite chamada de senhas por voz e gongo na TV. Ideal para estabelecimentos com atendimento presencial.
                                    </p>
                                    
                                    {selectedScreen.queueEnabled && (
                                        <div className="space-y-3">
                                            <div>
                                                <label className="block text-[9px] font-black text-zinc-500 uppercase mb-1.5 tracking-[0.25em]">Link do Painel do Operador (Atendente)</label>
                                                <div className="flex gap-2">
                                                    <input 
                                                        type="text" 
                                                        readOnly 
                                                        value={`${window.location.origin}/operador/${selectedScreen.id}`}
                                                        className="flex-1 min-w-0 bg-white shadow-sm border border-slate-300 rounded-2xl px-5 py-3.5 text-xs text-emerald-400 font-bold select-all focus:outline-none"
                                                    />
                                                    <button
                                                        onClick={() => {
                                                            navigator.clipboard.writeText(`${window.location.origin}/operador/${selectedScreen.id}`);
                                                            alert('Link copiado!');
                                                        }}
                                                        className="px-5 py-3.5 bg-zinc-800 hover:bg-zinc-700 text-white rounded-2xl font-black uppercase tracking-widest text-[10px] border border-slate-200 active:scale-95 transition-all cursor-pointer"
                                                    >
                                                        Copiar
                                                    </button>
                                                    <a
                                                        href={`/operador/${selectedScreen.id}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="px-5 py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl font-black uppercase tracking-widest text-[10px] flex items-center justify-center active:scale-95 transition-all"
                                                    >
                                                        Abrir Painel
                                                    </a>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                                <div className="shrink-0 w-full lg:w-auto">
                                    <button
                                        onClick={handleToggleQueue}
                                        className={`w-full lg:w-auto px-8 py-4 rounded-2xl font-black uppercase tracking-widest transition-all text-xs border ${
                                            selectedScreen.queueEnabled 
                                                ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20 hover:bg-emerald-500/20' 
                                                : 'bg-white shadow-sm border-slate-300 text-zinc-500 hover:bg-slate-100 hover:text-zinc-900'
                                        }`}
                                    >
                                        {selectedScreen.queueEnabled ? '✅ Fila Ativa' : '❌ Fila Inativa'}
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Global RSS and Ticker Defaults */}
                        <div className="bg-white border border-slate-200 p-6 lg:p-8 rounded-3xl shadow-2xl mb-12">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-[10px] font-black text-zinc-500 uppercase mb-3 ml-1 tracking-[0.2em]">RSS Padrão para Todas as Telas</label>
                                        <input
                                            type="text"
                                            value={globalRssUrl}
                                            onChange={(e) => setGlobalRssUrl(e.target.value)}
                                            placeholder="Cole a URL do feed RSS padrão..."
                                            className="w-full bg-white shadow-sm border border-slate-300 rounded-2xl px-6 py-4 focus:border-orange-500 transition-all outline-none text-zinc-900 font-medium text-sm"
                                        />
                                        <p className="text-[10px] text-zinc-500 mt-2 ml-1">Esse RSS será aplicado como item de notícias em todas as telas.</p>
                                    </div>
                                    <button
                                        onClick={applyRssToAllScreens}
                                        disabled={isSyncing}
                                        className="w-full bg-pink-600 text-white py-4 rounded-2xl font-black uppercase tracking-widest text-xs hover:bg-pink-500 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        Aplicar RSS para todas as telas
                                    </button>
                                </div>

                            </div>
                        </div>
                        </>
                        )}

                        {activeTab === 'comerciais' && (
                        <>
                        {/* Block Scheduling Control */}
                        {uniqueBlocks.length > 0 && (
                            <div className="bg-white border border-slate-200 p-6 lg:p-8 rounded-3xl shadow-2xl mb-12">
                                <h3 className="text-[10px] font-black text-zinc-500 uppercase mb-6 tracking-[0.2em] flex items-center gap-2">
                                    <Clock className="w-4 h-4" /> Agendamento de Blocos
                                </h3>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                                    {uniqueBlocks.map(block => {
                                        const schedule = localSchedules[block] || { startTime: '', endTime: '' };
                                        return (
                                            <div key={block} className="bg-white shadow-sm border border-slate-300 p-4 rounded-2xl relative">
                                                <div className="flex items-center justify-between mb-3">
                                                    <h4 className="font-bold text-zinc-900 text-sm truncate pr-2" title={block}>📁 {block}</h4>
                                                    <AnimatePresence>
                                                        {scheduleSaveStatus[block] && (
                                                            <motion.span 
                                                                key={`status-${block}`}
                                                                initial={{ opacity: 0, scale: 0.8 }}
                                                                animate={{ opacity: 1, scale: 1 }}
                                                                exit={{ opacity: 0, scale: 0.8 }}
                                                                className="text-[10px] font-black uppercase tracking-widest text-white bg-emerald-500 px-3 py-1 rounded-lg shadow-lg shadow-emerald-500/20 z-10 relative"
                                                            >
                                                                ✅ {scheduleSaveStatus[block]}
                                                            </motion.span>
                                                        )}
                                                    </AnimatePresence>
                                                </div>
                                                <div className="flex items-center gap-4">
                                                    <div className="flex-1">
                                                        <label className="block text-[9px] font-black text-zinc-500 uppercase mb-1">Início</label>
                                                        <input 
                                                            type="time" 
                                                            value={schedule.startTime}
                                                            onChange={(e) => handleScheduleChange(block, 'startTime', e.target.value)}
                                                            className="w-full bg-white shadow-sm border border-slate-300 rounded-xl px-3 py-2 focus:border-orange-500 transition-all outline-none text-zinc-900 text-xs"
                                                        />
                                                    </div>
                                                    <div className="flex-1">
                                                        <label className="block text-[9px] font-black text-zinc-500 uppercase mb-1">Fim</label>
                                                        <input 
                                                            type="time" 
                                                            value={schedule.endTime}
                                                            onChange={(e) => handleScheduleChange(block, 'endTime', e.target.value)}
                                                            className="w-full bg-white shadow-sm border border-slate-300 rounded-xl px-3 py-2 focus:border-orange-500 transition-all outline-none text-zinc-900 text-xs"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <section className="bg-white border border-slate-200 p-6 lg:p-8 rounded-3xl shadow-xl mb-12">
                            <div className="flex items-start gap-3 mb-6">
                                <div className="w-10 h-10 rounded-xl bg-orange-50 text-orange-600 flex items-center justify-center shrink-0"><Megaphone className="w-5 h-5" /></div>
                                <div>
                                    <h3 className="text-lg font-black">Programação de anúncios</h3>
                                    <p className="text-sm text-slate-500 mt-1">Ao iniciar a faixa, o player começa por um anúncio ativo; depois, os anúncios seguem na rotação até o horário terminar. Vídeos sempre tocam até o fim; imagens respeitam Exibição (Seg).</p>
                                </div>
                            </div>
                            <div className="space-y-3">
                                {playlist.filter(item => ['image', 'video'].includes(item.type)).map(item => {
                                    const schedule = item.adSchedule || { startTime: '', endTime: '', days: [0, 1, 2, 3, 4, 5, 6] };
                                    const days = schedule.days || [0, 1, 2, 3, 4, 5, 6];
                                    const weekDays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
                                    const readableName = getAdvertisementLabel(item);
                                    return (
                                        <div key={item.id} className="border border-slate-200 rounded-2xl p-4">
                                            <div className="flex flex-col xl:flex-row xl:items-center gap-4">
                                                <div className="flex items-center gap-3 min-w-0 xl:w-80">
                                                    <input
                                                        type="checkbox"
                                                        checked={item.isAdvertisement === true}
                                                        onChange={(event) => updateAdvertisement(item, {
                                                            isAdvertisement: event.target.checked,
                                                            adSchedule: item.adSchedule || { startTime: '', endTime: '', days: [0, 1, 2, 3, 4, 5, 6] }
                                                        }).catch(() => alert('Erro ao salvar o anúncio.'))}
                                                        className="w-4 h-4 accent-orange-500 shrink-0"
                                                    />
                                                    <div className="w-16 h-16 bg-slate-100 rounded-xl overflow-hidden shrink-0 relative">
                                                        {item.type === 'image' ? (
                                                            <img src={item.url} alt={`Prévia de ${readableName}`} className="w-full h-full object-cover" loading="lazy" />
                                                        ) : (
                                                            <video
                                                                src={item.url}
                                                                muted
                                                                playsInline
                                                                preload="metadata"
                                                                onLoadedMetadata={(event) => {
                                                                    const video = event.currentTarget;
                                                                    if (Number.isFinite(video.duration) && video.duration > 0) video.currentTime = Math.min(0.25, video.duration / 2);
                                                                }}
                                                                className="w-full h-full object-cover"
                                                            />
                                                        )}
                                                        {item.type === 'video' && <span className="absolute bottom-1 right-1 bg-black/75 text-white rounded px-1 text-[9px]">▶</span>}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-sm font-bold truncate" title={readableName}>{readableName}</p>
                                                        <p className="text-[10px] text-slate-500 truncate" title={item.url}>{new URL(item.url, window.location.origin).host}</p>
                                                        <input
                                                            key={`${item.id}-${item.adName || ''}`}
                                                            type="text"
                                                            defaultValue={item.adName || ''}
                                                            placeholder="Nome para identificar"
                                                            aria-label={`Nome do anúncio ${readableName}`}
                                                            onBlur={(event) => {
                                                                const adName = event.target.value.trim();
                                                                if (adName !== (item.adName || '')) updateItem(item.id, { adName }).catch(() => alert('Erro ao salvar o nome do anúncio.'));
                                                            }}
                                                            className="w-full mt-1 bg-white border border-slate-200 rounded-lg px-2 py-1 text-[10px] outline-none focus:border-orange-500"
                                                        />
                                                    </div>
                                                </div>
                                                {item.isAdvertisement && (
                                                    <>
                                                        <div className="flex flex-wrap items-center gap-3">
                                                            <label className="text-[10px] font-black uppercase text-slate-500">Das
                                                                <input type="time" value={schedule.startTime || ''} onChange={(event) => updateAdvertisement(item, { adSchedule: { startTime: event.target.value } }).catch(() => alert('Erro ao salvar o horário.'))} className="block mt-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-zinc-900" />
                                                            </label>
                                                            <label className="text-[10px] font-black uppercase text-slate-500">Até
                                                                <input type="time" value={schedule.endTime || ''} onChange={(event) => updateAdvertisement(item, { adSchedule: { endTime: event.target.value } }).catch(() => alert('Erro ao salvar o horário.'))} className="block mt-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-zinc-900" />
                                                            </label>
                                                            <label className="text-[10px] font-black uppercase text-slate-500" title="Quantidade de vezes que este comercial deve rodar dentro do horário configurado (deixe vazio para rodar na rotação normal)">Repetições
                                                                <input
                                                                    type="number"
                                                                    min="1"
                                                                    max="120"
                                                                    placeholder="Auto"
                                                                    value={schedule.repeatCount || ''}
                                                                    onChange={(event) => {
                                                                        const raw = event.target.value;
                                                                        const parsed = raw ? Math.max(1, parseInt(raw, 10) || 1) : '';
                                                                        updateAdvertisement(item, { adSchedule: { repeatCount: parsed } }).catch(() => alert('Erro ao salvar as repetições.'));
                                                                    }}
                                                                    className="block mt-1 w-20 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-zinc-900"
                                                                />
                                                            </label>
                                                        </div>
                                                        <div className="flex flex-wrap gap-1.5 md:ml-auto">
                                                            {weekDays.map((day, dayIndex) => {
                                                                const selected = days.includes(dayIndex);
                                                                return (
                                                                    <button
                                                                        key={day}
                                                                        type="button"
                                                                        aria-pressed={selected}
                                                                        onClick={() => updateAdvertisement(item, { adSchedule: { days: selected ? days.filter(value => value !== dayIndex) : [...days, dayIndex].sort() } }).catch(() => alert('Erro ao salvar os dias.'))}
                                                                        className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black ${selected ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                                                                    >{day}</button>
                                                                );
                                                            })}
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                            {item.isAdvertisement && (!schedule.startTime || !schedule.endTime || days.length === 0) && (
                                                <p className="text-xs text-amber-700 mt-3">Defina início, fim e pelo menos um dia para ativar este anúncio.</p>
                                            )}
                                        </div>
                                    );
                                })}
                                {!playlist.some(item => ['image', 'video'].includes(item.type)) && <p className="text-sm text-slate-500">Adicione uma imagem ou vídeo à playlist para programar um anúncio.</p>}
                            </div>
                            <p className="text-xs text-slate-400 mt-4">Os horários usam o fuso configurado no player (padrão: São Paulo). Faixas que cruzam a meia-noite são aceitas.</p>
                        </section>
                        </>
                        )}

                        {activeTab === 'midias' && (
                        <>
                        {/* Playlist Header */}
                        <div className="flex items-center justify-between mb-8 px-2">
                            <div className="flex items-center gap-4">
                                <h3 className="font-black text-2xl uppercase tracking-tighter text-zinc-600">Playlist Ativa ({playlist.length})</h3>
                            </div>
                            {playlist.length > 0 && (
                                <button onClick={handleClearPlaylist} className="text-[10px] font-black text-red-500 hover:text-red-400 uppercase tracking-widest bg-red-500/5 px-4 py-2 rounded-xl border border-red-500/10">
                                    Limpar Tudo
                                </button>
                            )}
                        </div>

                        <PlaylistGrid
                            playlist={playlist}
                            deleteItem={deleteItem}
                            moveItem={moveItem}
                            toggleItemActive={toggleItemActive}
                            getYoutubeId={getYoutubeId}
                            currentPlayingId={isScreenOnline(selectedScreen?.lastSeen) ? currentPlayingId : null}
                        />
                        </>
                        )}
                    </div>
                ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center p-12">
                        <div className="w-24 h-24 bg-white border border-slate-200 rounded-3xl flex items-center justify-center mb-8 shadow-2xl">
                            <Monitor className="w-10 h-10 text-zinc-700" />
                        </div>
                        <h2 className="text-3xl font-black mb-3 uppercase tracking-tighter leading-none italic">Selecione <span className="text-zinc-700">um Totem</span></h2>
                        <p className="text-zinc-600 max-w-xs mx-auto text-sm font-bold uppercase tracking-widest leading-relaxed opacity-50">Sua central de sinalização digital está pronta.</p>
                    </div>
                )}
            </main>
        </div>
    );
};

export default AdminPanel;
