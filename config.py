# Jarvis AI Configuration File

# Weather API Configuration
WEATHER_CONFIG = {
    'api_key': 'f953013832e235df386862e40fabda38',
    'base_url': 'http://api.openweathermap.org/data/2.5/weather',
    'default_city': 'Bengaluru',  # Change this to your city
    'units': 'metric'  # 'metric' for Celsius, 'imperial' for Fahrenheit
}

# Email Configuration (for email checking functionality)
EMAIL_CONFIG = {
    'smtp_server': 'smtp.gmail.com',
    'smtp_port': 587,
    'email': 'gupta2000rohit@gmail.com',
    'password': 'nozk jtrr yjlj vgpw',  # Replace xxxx with your 16-character App Password
    'imap_server': 'imap.gmail.com',
    'imap_port': 993
}

# System Applications Paths (customize based on your system)
APPLICATIONS = {
    # Windows System Applications
    'notepad': r'C:\Windows\System32\notepad.exe',
    'calculator': r'C:\Windows\System32\calc.exe',
    'paint': r'C:\Windows\System32\mspaint.exe',
    'file explorer': r'C:\Windows\explorer.exe',
    'control panel': r'C:\Windows\System32\control.exe',
    'task manager': r'C:\Windows\System32\taskmgr.exe',
    'command prompt': r'C:\Windows\System32\cmd.exe',
    'powershell': r'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe',
    'settings': 'ms-settings:',
    
    # Common Program Files Applications
    'chrome': r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'chrome-alt': r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    'firefox': r'C:\Program Files\Mozilla Firefox\firefox.exe',
    'edge': r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    
    # Microsoft Office (if installed)
    'word': r'C:\Program Files\Microsoft Office\root\Office16\WINWORD.EXE',
    'excel': r'C:\Program Files\Microsoft Office\root\Office16\EXCEL.EXE',
    'powerpoint': r'C:\Program Files\Microsoft Office\root\Office16\POWERPNT.EXE',
    'outlook': r'C:\Program Files\Microsoft Office\root\Office16\OUTLOOK.EXE',
    
    # Common User Applications
    'spotify': r'%APPDATA%\Spotify\Spotify.exe',
    'discord': r'%LOCALAPPDATA%\Discord\app-1.0.9013\Discord.exe',
    'teams': r'%LOCALAPPDATA%\Microsoft\Teams\current\Teams.exe',
    'zoom': r'C:\Users\%USERNAME%\AppData\Roaming\Zoom\bin\Zoom.exe',
    'vscode': r'C:\Users\%USERNAME%\AppData\Local\Programs\Microsoft VS Code\Code.exe',
    'skype': r'%APPDATA%\Microsoft\Windows\Start Menu\Programs\Skype\Skype.exe',
    'vlc': r'C:\Program Files\VideoLAN\VLC\vlc.exe',
    'steam': r'C:\Program Files (x86)\Steam\steam.exe',
    'whatsapp': r'%LOCALAPPDATA%\WhatsApp\WhatsApp.exe',
    'telegram': r'%APPDATA%\Telegram Desktop\Telegram.exe',
    
    # Add your custom applications with their full paths here
    # 'app_name': r'C:\Path\To\Your\App.exe',
}

# Website URLs
WEBSITES = {
    'youtube': 'https://www.youtube.com',
    'linkedin': 'https://www.linkedin.com',
    'google': 'https://www.google.com',
    'github': 'https://www.github.com',
    'facebook': 'https://www.facebook.com',
    'twitter': 'https://www.twitter.com',
    'instagram': 'https://www.instagram.com',
    'amazon': 'https://www.amazon.com',
    'netflix': 'https://www.netflix.com',
    'gmail': 'https://www.gmail.com',
    'reddit': 'https://www.reddit.com',
    'spotify': 'https://open.spotify.com',
    'wikipedia': 'https://www.wikipedia.org',
    'maps': 'https://www.google.com/maps'
}

# Common Program Files Locations (for app search)
PROGRAM_DIRS = [
    r'C:\Program Files',
    r'C:\Program Files (x86)',
    r'C:\Users\%USERNAME%\AppData\Local',
    r'C:\Users\%USERNAME%\AppData\Roaming',
    r'C:\Users\%USERNAME%\AppData\Local\Programs',
]

# Voice Settings
VOICE_SETTINGS = {
    'rate': 150,  # Speech rate (words per minute)
    'volume': 1.0,  # Volume level (0.0 to 1.0)
    'voice_id': 0  # Voice index (0 for male, 1 for female usually)
}

# Wake Word Settings
WAKE_WORD = "jarvis"
# Optional: allow multiple wake-word variants
WAKE_WORDS = ["jarvis", "hey jarvis"]

# Microphone selection (None uses system default). To pick a device, set an index
# from the list shown by the "Test Mic" button (e.g., 0, 1, 2 ...).
MIC_DEVICE_INDEX = None

# LLM Provider Settings
# Options: 'deepseek' or 'openrouter'
LLM_PROVIDER = 'openrouter'

# DeepSeek (legacy) Settings
DEEPSEEK_API_KEY = ""
DEEPSEEK_API_URL = "https://api.deepseek.com/v1/chat/completions"
DEEPSEEK_MODEL = "deepseek-chat"

# OpenRouter Settings
# Use environment variables when possible:
#   OPENROUTER_API_KEY, OPENROUTER_SITE (HTTP-Referer), OPENROUTER_SITE_NAME (X-Title)
OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions"
OPENROUTER_MODEL = "openai/gpt-4o"
OPENROUTER_MAX_TOKENS = 800  # Keep within your credit limit
OPENROUTER_TEMPERATURE = 0.7

# GUI Settings
GUI_SETTINGS = {
    'window_width': 800,
    'window_height': 600,
    'theme': 'dark',  # 'dark' or 'light'
    'accent_color': '#007acc'
}

# Screenshot Settings
SCREENSHOT_SETTINGS = {
    'save_directory': './screenshots/',  # Directory to save screenshots
    'format': 'png'  # Image format
}

# Sensitivity defaults
SENSITIVITY = {
    'initial_energy_threshold': 120,   # Lower -> more sensitive
    'dynamic_energy_threshold': True,  # Let recognizer adapt
    'adjust_duration_seconds': 1.5     # Ambient noise calibration duration
}
