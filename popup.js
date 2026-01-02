// popup.js - Popup UI for statistics
document.addEventListener('DOMContentLoaded', async () => {
  const loadingEl = document.getElementById('loading');
  const contentEl = document.getElementById('content');
  const totalBlockedEl = document.getElementById('totalBlocked');
  const lastUpdatedEl = document.getElementById('lastUpdated');
  const cachedProfilesEl = document.getElementById('cachedProfiles');
  const countryListEl = document.getElementById('countryList');
  const noCountriesEl = document.getElementById('noCountries');
  const clearCacheBtn = document.getElementById('clearCache');
  const refreshStatsBtn = document.getElementById('refreshStats');
  const statusEl = document.getElementById('status');

  let stats = null;
  let cacheSize = 0;

  // Country flag emoji mapping
  const countryFlags = {
    'India': '🇮🇳',
    'IN': '🇮🇳',
    'United States': '🇺🇸',
    'US': '🇺🇸',
    'United Kingdom': '🇬🇧',
    'UK': '🇬🇧',
    'Canada': '🇨🇦',
    'CA': '🇨🇦',
    'Australia': '🇦🇺',
    'AU': '🇦🇺',
    'Germany': '🇩🇪',
    'DE': '🇩🇪',
    'France': '🇫🇷',
    'FR': '🇫🇷',
    'Japan': '🇯🇵',
    'JP': '🇯🇵',
    'China': '🇨🇳',
    'CN': '🇨🇳',
    'Brazil': '🇧🇷',
    'BR': '🇧🇷',
    'Russia': '🇷🇺',
    'RU': '🇷🇺'
  };

  // Get flag emoji for country
  function getFlagEmoji(country) {
    return countryFlags[country] || '🌐';
  }

  // Format number with commas
  function formatNumber(num) {
    return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // Get cache size
  async function getCacheSize() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "GET_CACHE_INFO" });
      return response?.size || 0;
    } catch (e) {
      console.error("Failed to get cache size:", e);
      return 0;
    }
  }

  // Load statistics
  async function loadStats() {
    try {
      // Get stats from background
      const response = await chrome.runtime.sendMessage({ type: "GET_STATS" });
      
      if (response?.ok) {
        stats = response.stats;
        
        // Update UI
        totalBlockedEl.textContent = formatNumber(stats.totalBlocked || 0);
        
        // Get cache size
        cacheSize = await getCacheSize();
        cachedProfilesEl.textContent = formatNumber(cacheSize);
        
        // Update last updated time
        lastUpdatedEl.textContent = 'Just now';
        
        // Update country list
        updateCountryList();
        
        // Update status based on blocking activity
        if (stats.totalBlocked > 0) {
          statusEl.textContent = `Active - Blocked ${stats.totalBlocked} profiles`;
        } else {
          statusEl.textContent = 'Active - No blocks yet';
        }
        
        // Show content
        loadingEl.classList.add('hidden');
        contentEl.classList.remove('hidden');
      }
    } catch (error) {
      console.error("Failed to load stats:", error);
      loadingEl.innerHTML = `
        <div style="color: #ff4444; font-size: 24px;">⚠️</div>
        <p>Failed to load statistics</p>
        <button onclick="location.reload()" style="
          background: rgba(255,255,255,0.2);
          color: white;
          border: none;
          padding: 8px 16px;
          border-radius: 4px;
          margin-top: 10px;
          cursor: pointer;
        ">Retry</button>
      `;
    }
  }

  // Update country list
  function updateCountryList() {
    const byCountry = stats.byCountry || {};
    const countries = Object.entries(byCountry);
    
    if (countries.length === 0) {
      countryListEl.innerHTML = '';
      noCountriesEl.classList.remove('hidden');
      return;
    }
    
    noCountriesEl.classList.add('hidden');
    
    // Sort by count (descending)
    countries.sort((a, b) => b[1] - a[1]);
    
    // Generate HTML for country list
    countryListEl.innerHTML = countries.map(([country, count]) => `
      <div class="country-item">
        <div class="country-name">
          <span class="country-flag">${getFlagEmoji(country)}</span>
          <span>${country}</span>
        </div>
        <div class="country-count">${formatNumber(count)}</div>
      </div>
    `).join('');
  }

  // Clear cache
  clearCacheBtn.addEventListener('click', async () => {
    if (!confirm('Clear all cached profile data? This will not unblock users, but will require re-checking locations.')) {
      return;
    }
    
    try {
      clearCacheBtn.disabled = true;
      clearCacheBtn.innerHTML = '<span>⏳</span> Clearing...';
      
      await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
      
      // Reload stats
      await loadStats();
      
      clearCacheBtn.disabled = false;
      clearCacheBtn.innerHTML = '<span>🗑️</span> Clear Cache';
      
      // Show success message
      const originalText = statusEl.textContent;
      statusEl.textContent = 'Cache cleared successfully!';
      statusEl.style.color = '#4CAF50';
      
      setTimeout(() => {
        statusEl.textContent = originalText;
        statusEl.style.color = '';
      }, 2000);
    } catch (error) {
      console.error("Failed to clear cache:", error);
      alert('Failed to clear cache');
      clearCacheBtn.disabled = false;
      clearCacheBtn.innerHTML = '<span>🗑️</span> Clear Cache';
    }
  });

  // Refresh stats
  refreshStatsBtn.addEventListener('click', async () => {
    refreshStatsBtn.disabled = true;
    refreshStatsBtn.innerHTML = '<span>⏳</span> Refreshing...';
    
    await loadStats();
    
    refreshStatsBtn.disabled = false;
    refreshStatsBtn.innerHTML = '<span>🔄</span> Refresh';
    
    // Show refreshed message
    const originalText = statusEl.textContent;
    statusEl.textContent = 'Statistics refreshed!';
    
    setTimeout(() => {
      statusEl.textContent = originalText;
    }, 1000);
  });

  // Also add a GET_CACHE_INFO message handler to background.js
  // Add this to chrome.runtime.onMessage.addListener in background.js:
  /*
  if (msg?.type === "GET_CACHE_INFO") {
    const cache = await getCache();
    const size = Object.keys(cache).length;
    return sendResponse({ ok: true, size });
  }
  */

  // Load initial stats
  await loadStats();
});