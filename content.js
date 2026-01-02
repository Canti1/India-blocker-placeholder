// content.js - Twitter/X content blocker
const DEBUG = false; // Set to true for console logs

function contentLog(...args) {
  if (DEBUG) console.log("[BTC-content]", ...args);
}

function contentWarn(...args) {
  if (DEBUG) console.warn("[BTC-content]", ...args);
}

// DOM observer to handle dynamically loaded content
let observer = null;
let isInitialized = false;
let processedProfiles = new Set();

// User blocking states
const BLOCK_STATES = {
  UNCHECKED: 0,
  NOT_INDIA: 1,
  INDIA: 2,
  ERROR: 3
};

// User data cache in content script
const userDataCache = new Map();

// Initialize the content script
async function init() {
  if (isInitialized) return;
  
  contentLog("Initializing Twitter/X content blocker");
  
  // Start observing the DOM
  startObserver();
  
  // Process existing content
  processPage();
  
  // Listen for messages from background script
  chrome.runtime.onMessage.addListener(handleMessage);
  
  isInitialized = true;
  
  // Check for user preferences
  const prefs = await getPrefs();
  if (prefs.logOnce) {
    contentLog("Extension active - blocking Indian profiles");
  }
}

// Get preferences from background
async function getPrefs() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "GET_PREFS" });
    if (response?.ok) {
      return response.prefs || { debug: false, logOnce: true, blockUnresolved: false };
    }
  } catch (e) {
    contentWarn("Failed to get prefs:", e);
  }
  return { debug: false, logOnce: true, blockUnresolved: false };
}

// Start MutationObserver to handle dynamic content
function startObserver() {
  observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
        // Small delay to allow Twitter's React to render
        setTimeout(processPage, 100);
      }
    }
  });
  
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
  
  contentLog("DOM observer started");
}

// Process the page for user profiles
async function processPage() {
  // Process tweets/articles
  processTweets();
  
  // Process user profiles
  processUserProfiles();
  
  // Process timeline
  processTimeline();
  
  // Process who-to-follow suggestions
  processSuggestions();
}

// Process individual tweets
async function processTweets() {
  const tweetSelectors = [
    'article[data-testid="tweet"]',
    'div[data-testid="tweet"]',
    '[data-testid="tweetDetail"]',
    'div[role="article"]'
  ];
  
  for (const selector of tweetSelectors) {
    const tweets = document.querySelectorAll(selector);
    
    for (const tweet of tweets) {
      if (tweet.dataset.btcProcessed) continue;
      
      try {
        const username = extractUsernameFromTweet(tweet);
        if (username) {
          await checkAndBlockUser(username, tweet);
        }
        
        tweet.dataset.btcProcessed = 'true';
      } catch (e) {
        contentWarn("Error processing tweet:", e);
      }
    }
  }
}

// Process user profile pages
async function processUserProfiles() {
  // Check if we're on a profile page
  const profileHeader = document.querySelector('div[data-testid="UserName"]');
  if (!profileHeader) return;
  
  const profileContainer = profileHeader.closest('div[data-testid="primaryColumn"]') || 
                          profileHeader.closest('main') ||
                          document.body;
  
  if (profileContainer.dataset.btcProfileProcessed) return;
  
  try {
    // Extract username from profile page URL
    const path = window.location.pathname;
    const match = path.match(/\/([^\/]+)$/);
    if (match) {
      const username = match[1].replace('@', '');
      
      // Extract profile data from the page
      const profileData = extractProfileDataFromPage();
      
      // Send to background for caching
      if (profileData.location || profileData.bio) {
        chrome.runtime.sendMessage({
          type: "SET_PROFILE",
          handle: username,
          profile: profileData
        }).catch(() => {});
      }
      
      // Check if this user should be blocked
      const shouldBlock = await checkUserLocation(username, profileData);
      if (shouldBlock) {
        blockProfilePage(username);
      }
    }
    
    profileContainer.dataset.btcProfileProcessed = 'true';
  } catch (e) {
    contentWarn("Error processing profile page:", e);
  }
}

// Process timeline items
async function processTimeline() {
  const timelineItems = document.querySelectorAll('[data-testid="cellInnerDiv"]');
  
  for (const item of timelineItems) {
    if (item.dataset.btcProcessed) continue;
    
    try {
      const username = extractUsernameFromTimelineItem(item);
      if (username) {
        await checkAndBlockUser(username, item);
      }
      
      item.dataset.btcProcessed = 'true';
    } catch (e) {
      contentWarn("Error processing timeline item:", e);
    }
  }
}

// Process "Who to follow" suggestions
async function processSuggestions() {
  const suggestionSelectors = [
    '[data-testid="UserCell"]',
    '[data-testid="suggestion"]',
    'div[role="button"][data-testid*="follow"]',
    'div[data-testid="UserRecommendation"]'
  ];
  
  for (const selector of suggestionSelectors) {
    const suggestions = document.querySelectorAll(selector);
    
    for (const suggestion of suggestions) {
      if (suggestion.dataset.btcProcessed) continue;
      
      try {
        const username = extractUsernameFromSuggestion(suggestion);
        if (username) {
          await checkAndBlockUser(username, suggestion);
        }
        
        suggestion.dataset.btcProcessed = 'true';
      } catch (e) {
        contentWarn("Error processing suggestion:", e);
      }
    }
  }
}

// Extract username from a tweet element
function extractUsernameFromTweet(tweet) {
  // Try multiple selectors for username
  const selectors = [
    'a[href*="/"] span',
    'div[data-testid="User-Name"] a[href*="/"]',
    'a[role="link"][href*="/"]',
    'div[dir="ltr"] span'
  ];
  
  for (const selector of selectors) {
    const element = tweet.querySelector(selector);
    if (element) {
      const text = element.textContent || '';
      const match = text.match(/@(\w+)/);
      if (match) return match[1];
    }
  }
  
  // Try to get from link href
  const links = tweet.querySelectorAll('a[href*="/"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    const match = href.match(/\/([^\/]+)$/);
    if (match && !href.includes('/status/')) {
      return match[1].replace('@', '');
    }
  }
  
  return null;
}

// Extract username from timeline item
function extractUsernameFromTimelineItem(item) {
  const links = item.querySelectorAll('a[href*="/"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    if (href.startsWith('/') && href.length > 1 && !href.includes('/status/')) {
      const username = href.replace('/', '').replace('@', '');
      if (username && !username.includes('/')) {
        return username;
      }
    }
  }
  return null;
}

// Extract username from suggestion
function extractUsernameFromSuggestion(suggestion) {
  const links = suggestion.querySelectorAll('a[href*="/"]');
  for (const link of links) {
    const href = link.getAttribute('href') || '';
    const match = href.match(/\/([^\/]+)$/);
    if (match) {
      return match[1].replace('@', '');
    }
  }
  return null;
}

// Extract profile data from profile page
function extractProfileDataFromPage() {
  const data = {
    location: '',
    bio: '',
    locationIso2: ''
  };
  
  // Extract location
  const locationElement = document.querySelector('[data-testid="UserLocation"]') ||
                         document.querySelector('[data-testid="UserProfileHeader_Items"] span') ||
                         document.querySelector('span[dir="ltr"]');
  
  if (locationElement) {
    data.location = (locationElement.textContent || '').trim();
    
    // Try to extract ISO2 code from location
    if (data.location.toLowerCase().includes('india')) {
      data.locationIso2 = 'IN';
    }
  }
  
  // Extract bio
  const bioElement = document.querySelector('[data-testid="UserDescription"]') ||
                     document.querySelector('div[data-testid="UserDescription"]') ||
                     document.querySelector('div[dir="ltr"]');
  
  if (bioElement) {
    data.bio = (bioElement.textContent || '').trim();
  }
  
  return data;
}

// Check if a user is from India and block if needed
async function checkAndBlockUser(username, element) {
  if (processedProfiles.has(username)) return;
  
  try {
    // Get cached profile data
    let profileData = userDataCache.get(username);
    
    if (!profileData) {
      // Try to get from background cache
      const cacheResponse = await chrome.runtime.sendMessage({
        type: "GET_PROFILE",
        handle: username
      });
      
      if (cacheResponse?.ok && cacheResponse.cached) {
        profileData = cacheResponse.profile;
        userDataCache.set(username, profileData);
      } else {
        // Extract from element if available
        profileData = extractProfileDataFromElement(element);
        if (profileData.location || profileData.bio) {
          userDataCache.set(username, profileData);
          
          // Send to background for caching
          chrome.runtime.sendMessage({
            type: "SET_PROFILE",
            handle: username,
            profile: profileData
          }).catch(() => {});
        }
      }
    }
    
    // Check location
    const shouldBlock = await checkUserLocation(username, profileData);
    
    if (shouldBlock) {
      blockElement(element, username);
      processedProfiles.add(username);
    }
  } catch (e) {
    contentWarn(`Error checking user ${username}:`, e);
  }
}

// Extract profile data from element
function extractProfileDataFromElement(element) {
  const data = {
    location: '',
    bio: '',
    locationIso2: ''
  };
  
  // Try to find location in element
  const spans = element.querySelectorAll('span');
  for (const span of spans) {
    const text = (span.textContent || '').toLowerCase();
    if (text.includes('location') || text.includes('located')) {
      const parent = span.parentElement;
      if (parent) {
        const sibling = parent.nextElementSibling;
        if (sibling) {
          data.location = sibling.textContent || '';
          
          if (data.location.toLowerCase().includes('india')) {
            data.locationIso2 = 'IN';
          }
        }
      }
    }
  }
  
  return data;
}

// Check user location with background script
async function checkUserLocation(username, profileData = {}) {
  try {
    const response = await chrome.runtime.sendMessage({
      type: "CHECK_LOCATION",
      profile: profileData
    });
    
    if (response?.ok && response.result?.isIndia) {
      contentLog(`Blocking jeet: @${username}`);
      
      // Increment block counter
      chrome.runtime.sendMessage({
        type: "INCREMENT_BLOCK",
        country: "India",
        ruleId: "india_location_block",
        nickname: username,
        iso2: response.result.iso2 || "IN"
      }).catch(() => {});
      
      return true;
    }
  } catch (e) {
    contentWarn(`Error checking location for ${username}:`, e);
  }
  
  return false;
}

// Block an element by hiding it
function blockElement(element, username) {
  // Add visual indicator
  element.style.opacity = '0.3';
  element.style.filter = 'grayscale(100%)';
  element.style.borderLeft = '4px solid #ff4444';
  
// Add blocking overlay
const overlay = document.createElement('div');
overlay.className = 'btc-block-overlay';
overlay.innerHTML = `
  <div style="
    background: rgba(255, 68, 68, 0.9);
    color: white;
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 12px;
    font-weight: bold;
    margin: 4px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  ">
    <span>🚫 Blocked: Jeet from India (@${username})</span>
    <button class="btc-unblock-btn" data-username="${username}" style="
      background: white;
      color: #ff4444;
      border: none;
      padding: 2px 8px;
      border-radius: 3px;
      font-size: 11px;
      cursor: pointer;
      margin-left: 8px;
    ">Show</button>
  </div>
`;
  
  element.prepend(overlay);
  
  // Add click handler for unblock button
  const unblockBtn = overlay.querySelector('.btc-unblock-btn');
  if (unblockBtn) {
    unblockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      unblockElement(element, username);
    });
  }
  
  // Store original display for potential unblock
  element.dataset.btcOriginalDisplay = element.style.display || '';
  
  // Optional: Completely hide the element
  // element.style.display = 'none';
}

// Unblock an element
function unblockElement(element, username) {
  // Remove visual blocking
  element.style.opacity = '';
  element.style.filter = '';
  element.style.borderLeft = '';
  element.style.display = element.dataset.btcOriginalDisplay || '';
  
  // Remove overlay
  const overlay = element.querySelector('.btc-block-overlay');
  if (overlay) {
    overlay.remove();
  }
  
  // Remove from processed set
  processedProfiles.delete(username);
  
  contentLog(`Unblocked user: @${username}`);
}

// Block entire profile page
function blockProfilePage(username) {
  const mainContent = document.querySelector('main') || 
                     document.querySelector('[data-testid="primaryColumn"]') ||
                     document.body;
  
  if (mainContent && !mainContent.querySelector('.btc-profile-blocked')) {
    const blocker = document.createElement('div');
    blocker.className = 'btc-profile-blocked';
    blocker.innerHTML = `
      <div style="
        text-align: center;
        padding: 40px 20px;
        background: #fff0f0;
        border: 2px solid #ff4444;
        border-radius: 8px;
        margin: 20px;
      ">
        <div style="font-size: 48px; margin-bottom: 20px;">🚫</div>
        <h2 style="color: #ff4444; margin-bottom: 10px;">Jeet Blocked</h2>
        <p style="color: #666; margin-bottom: 20px;">
          @${username} is a jeet and has been blocked by your extension settings.
        </p>
        <button id="btc-viewAnyway" style="
          background: #ff4444;
          color: white;
          border: none;
          padding: 8px 16px;
          border-radius: 4px;
          cursor: pointer;
          font-weight: bold;
        ">View Anyway</button>
      </div>
    `;
    
    // Replace content
    mainContent.innerHTML = '';
    mainContent.appendChild(blocker);
    
    // Add click handler
    document.getElementById('btc-viewAnyway')?.addEventListener('click', () => {
      location.reload();
    });
  }
}

// Handle messages from background script
function handleMessage(message, sender, sendResponse) {
  if (message.type === "PROFILE_UPDATED") {
    // Update local cache
    userDataCache.set(message.handle, message.profile);
    
    // Reprocess page if this user is visible
    setTimeout(() => {
      const elements = document.querySelectorAll(`[href*="/${message.handle}"]`);
      for (const element of elements) {
        const container = element.closest('article') || element.closest('[data-testid="tweet"]');
        if (container) {
          container.dataset.btcProcessed = '';
          processPage();
        }
      }
    }, 500);
    
    sendResponse({ ok: true });
    return true;
  }
  
  sendResponse({ ok: false, error: "Unknown message type" });
  return false;
}

// Add CSS styles
function addStyles() {
  const style = document.createElement('style');
  style.textContent = `
    .btc-block-overlay {
      transition: all 0.3s ease;
    }
    
    .btc-unblock-btn:hover {
      background: #f0f0f0 !important;
    }
    
    [data-btc-processed="true"] {
      position: relative;
    }
    
    .btc-profile-blocked {
      animation: fadeIn 0.5s ease;
    }
    
    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
  `;
  document.head.appendChild(style);
}

// Start the extension
(function start() {
  // Wait for page to load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(() => {
        addStyles();
        init();
      }, 1000);
    });
  } else {
    setTimeout(() => {
      addStyles();
      init();
    }, 1000);
  }
  
  // Also start when URL changes (Twitter's SPA navigation)
  let lastUrl = location.href;
  new MutationObserver(() => {
    const url = location.href;
    if (url !== lastUrl) {
      lastUrl = url;
      setTimeout(() => {
        processedProfiles.clear();
        processPage();
      }, 1000);
    }
  }).observe(document, { subtree: true, childList: true });
})();