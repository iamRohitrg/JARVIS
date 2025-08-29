# 🤖 Jarvis AI Assistant

A voice-controlled AI assistant for your laptop, inspired by Iron Man's Jarvis. This application uses speech recognition, text-to-speech, and the DeepSeek API to provide a comprehensive AI assistant experience.

## ✨ Features

### 🎤 Voice Control
- **Wake Word Activation**: Say "Jarvis" to activate the assistant
- **Speech Recognition**: Uses Google's speech recognition API
- **Text-to-Speech**: Natural voice responses
- **Background Listening**: Continuous voice monitoring

### 🤖 AI Integration
- **DeepSeek API**: Powered by advanced AI for intelligent responses
- **Question Answering**: Ask any question and get AI-powered answers
- **Conversation Memory**: Maintains context in conversations

### 💻 System Control
- **Application Launch**: Open applications with voice commands
- **System Information**: Get CPU, memory, and disk usage
- **Screenshot Capture**: Take screenshots with voice commands
- **Time and Date**: Get current time and date information
- **Shutdown Control**: Safely shutdown your computer

### 🌦️ Weather Updates
- **OpenWeather API**: Get real-time weather for any city
- **Voice Commands**: Ask for weather in your city or any location

### 🎨 Modern GUI
- **Dark Theme**: Sleek, modern interface
- **Real-time Status**: Visual feedback for listening state
- **Conversation Log**: Complete history of interactions
- **Quick Actions**: One-click access to common functions

## 🚀 Installation

### Prerequisites
- Python 3.7 or higher
- Windows 10/11 (optimized for Windows)
- Microphone and speakers
- Internet connection

### Step 1: Clone or Download
```bash
# If using git
git clone <repository-url>
cd jarvis_ai

# Or download and extract the files
```

### Step 2: Install Dependencies
```bash
pip install -r requirements.txt
```

### Step 3: Configure Settings
Edit `config.py` to customize:
- Voice settings (speed, volume, voice type)
- Application paths
- Email configuration (Gmail App Password required)
- Weather API (OpenWeather API key required)
- GUI preferences

### Step 4: Run Jarvis
```bash
# Basic version
python jarvis.py

# Enhanced version (recommended)
python jarvis_enhanced.py
```

## 🎯 Voice Commands

### Basic Commands
- **"Jarvis"** - Wake word to activate the assistant
- **"What time is it?"** - Get current time and date
- **"Take a screenshot"** - Capture your screen
- **"System info"** - Get system performance information

### Application Control
- **"Open notepad"** - Launch Notepad
- **"Open chrome"** - Launch Google Chrome
- **"Open calculator"** - Launch Calculator
- **"Open spotify"** - Launch Spotify

### AI Questions
- **"What's the weather?"** - Get current weather for your default city
- **"What's the weather in [city]?"** - Get weather for any city
- **"Tell me a joke"** - Get AI-generated jokes
- **"How do I cook pasta?"** - Get cooking instructions
- **"Explain quantum physics"** - Learn about complex topics

### System Control
- **"Shutdown computer"** - Safely shutdown (with confirmation)
- **"Check my email"** - Check recent emails (requires Gmail App Password)
- **"Goodbye"** - Exit Jarvis

## ⚙️ Configuration

### Voice Settings
Edit `config.py` to customize voice behavior:
```python
VOICE_SETTINGS = {
    'rate': 175,        # Speech rate (words per minute)
    'volume': 1.0,      # Volume level (0.0 to 1.0)
    'voice_id': 0       # Voice index (0 for male, 1 for female)
}
```

### Application Paths
Add or modify applications in `config.py`:
```python
APPLICATIONS = {
    'notepad': r'C:\Windows\System32\notepad.exe',
    'chrome': r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    'spotify': r'%APPDATA%\Spotify\Spotify.exe',
    # Add your own applications here
}
```

### Email Setup (Optional)
To enable email functionality:
1. Edit `config.py` with your Gmail address
2. Generate a Gmail App Password (Google Account > Security > App Passwords)
3. Use the App Password in place of your regular password
4. Enable IMAP in your Gmail settings

### Weather Setup
To enable weather functionality:
1. Sign up at [OpenWeatherMap](https://openweathermap.org/api) and get your API key
2. Edit `config.py`:
```python
WEATHER_CONFIG = {
    'api_key': 'your_openweather_api_key',
    'base_url': 'http://api.openweathermap.org/data/2.5/weather',
    'default_city': 'Mumbai',
    'units': 'metric'
}
```
3. Use voice commands like "What's the weather?" or "What's the weather in London?"

## 🔧 Troubleshooting

### Common Issues

**Speech Recognition Not Working:**
- Check microphone permissions
- Ensure internet connection is stable
- Try adjusting microphone sensitivity

**DeepSeek API Errors:**
- Verify API key is correct
- Check internet connection
- Ensure API key has sufficient credits

**Application Launch Issues:**
- Verify application paths in config.py
- Check if applications are installed
- Run as administrator if needed

### Performance Tips
- Use a good quality microphone for better recognition
- Close unnecessary applications to reduce CPU usage
- Ensure stable internet connection for AI responses

## 🛡️ Security Notes

- **API Key**: Keep your DeepSeek API key secure
- **Email Credentials**: Use app passwords for email access
- **System Access**: Jarvis can control your system, use responsibly
- **Privacy**: Voice data is processed by Google's speech recognition

## 📁 Project Structure

```
jarvis_ai/
├── jarvis.py              # Basic version
├── jarvis_enhanced.py     # Enhanced version (recommended)
├── config.py              # Configuration settings
├── requirements.txt       # Python dependencies
├── README.md             # This file
└── screenshots/          # Screenshot storage (auto-created)
```

## 🤝 Contributing

Feel free to contribute to this project by:
- Adding new voice commands
- Improving the GUI
- Adding new features
- Fixing bugs
- Improving documentation

## 📄 License

This project is open source and available under the MIT License.

## 🙏 Acknowledgments

- **DeepSeek**: For providing the AI API
- **Google**: For speech recognition services
- **Iron Man**: For the inspiration behind Jarvis

## 📞 Support

If you encounter any issues or have questions:
1. Check the troubleshooting section
2. Review the configuration options
3. Ensure all dependencies are installed correctly

---

**Enjoy your personal AI assistant! 🚀**



