import speech_recognition as sr
import pyttsx3
import requests
import json
import os
import subprocess
import webbrowser
import smtplib
import threading
import tkinter as tk
from tkinter import ttk, scrolledtext, messagebox
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import datetime
import pyautogui
import psutil
import imaplib
import email
import ctypes
import urllib.parse
from email.header import decode_header
import config

class JarvisEnhanced:
    def __init__(self):
        # Initialize speech recognition and synthesis
        self.recognizer = sr.Recognizer()
        mic_index = getattr(config, 'MIC_DEVICE_INDEX', None)
        try:
            self.microphone = sr.Microphone(device_index=mic_index)
        except Exception:
            self.microphone = sr.Microphone()
        self.engine = pyttsx3.init()
        
        # Configure speech engine from config
        voices = self.engine.getProperty('voices')
        self.engine.setProperty('voice', voices[config.VOICE_SETTINGS['voice_id']].id)
        self.engine.setProperty('rate', config.VOICE_SETTINGS['rate'])
        self.engine.setProperty('volume', config.VOICE_SETTINGS['volume'])
        
        # LLM configuration
        self.llm_provider = getattr(config, 'LLM_PROVIDER', 'deepseek')
        if self.llm_provider == 'openrouter':
            self.api_url = config.OPENROUTER_API_URL
            self.model = config.OPENROUTER_MODEL
            # Read from environment per user's example
            self.api_key = os.getenv('OPENROUTER_API_KEY', '')
            self.or_referer = os.getenv('OPENROUTER_SITE', '')
            self.or_title = os.getenv('OPENROUTER_SITE_NAME', '')
        else:
            # DeepSeek (default)
            self.api_key = os.getenv('DEEPSEEK_API_KEY', config.DEEPSEEK_API_KEY)
            self.api_url = config.DEEPSEEK_API_URL
            self.model = getattr(config, 'DEEPSEEK_MODEL', 'deepseek-chat')
        
        # System state
        self.is_listening = False
        self.wake_word = config.WAKE_WORD
        self.shutdown_timer = None
        self.awaiting_shutdown_confirmation = False
        
        # Create GUI
        self.create_gui()
        
        # Adjust for ambient noise
        with self.microphone as source:
            self.recognizer.adjust_for_ambient_noise(source, duration=getattr(config, 'SENSITIVITY', {}).get('adjust_duration_seconds', 1.0))
        # Adaptive detection settings from config
        self.recognizer.dynamic_energy_threshold = getattr(config, 'SENSITIVITY', {}).get('dynamic_energy_threshold', True)
        self.recognizer.energy_threshold = getattr(config, 'SENSITIVITY', {}).get('initial_energy_threshold', 150)
        self.recognizer.pause_threshold = 0.6
        self.recognizer.non_speaking_duration = 0.3
    
    def create_gui(self):
        """Create the enhanced GUI window"""
        self.root = tk.Tk()
        self.root.title("Jarvis AI Assistant - Enhanced")
        self.root.geometry(f"{config.GUI_SETTINGS['window_width']}x{config.GUI_SETTINGS['window_height']}")
        self.root.configure(bg='#1e1e1e')
        
        # Make window resizable
        self.root.resizable(True, True)
        
        # Style configuration
        style = ttk.Style()
        style.theme_use('clam')
        style.configure('Custom.TButton', background=config.GUI_SETTINGS['accent_color'], foreground='white')
        
        # Main frame
        main_frame = tk.Frame(self.root, bg='#1e1e1e')
        main_frame.pack(fill=tk.BOTH, expand=True, padx=20, pady=20)
        
        # Title with icon
        title_frame = tk.Frame(main_frame, bg='#1e1e1e')
        title_frame.pack(fill=tk.X, pady=10)
        
        title_label = tk.Label(title_frame, text="🤖 JARVIS AI ASSISTANT", 
                              font=("Arial", 24, "bold"), 
                              fg=config.GUI_SETTINGS['accent_color'], bg='#1e1e1e')
        title_label.pack()
        
        subtitle_label = tk.Label(title_frame, text="Your Personal AI Companion", 
                                 font=("Arial", 12), 
                                 fg='#888888', bg='#1e1e1e')
        subtitle_label.pack()
        
        # Status and controls frame
        control_frame = tk.Frame(main_frame, bg='#1e1e1e')
        control_frame.pack(fill=tk.X, pady=10)
        
        # Status indicator
        status_frame = tk.Frame(control_frame, bg='#1e1e1e')
        status_frame.pack(side=tk.LEFT, fill=tk.X, expand=True)
        
        self.status_label = tk.Label(status_frame, text="Status: Ready", 
                                    font=("Arial", 12), 
                                    fg='#00ff00', bg='#1e1e1e')
        self.status_label.pack(side=tk.LEFT)
        
        # Control buttons
        button_frame = tk.Frame(control_frame, bg='#1e1e1e')
        button_frame.pack(side=tk.RIGHT)
        
        self.start_button = tk.Button(button_frame, text="🎤 Start Listening", 
                                     command=self.start_listening,
                                     bg='#28a745', fg='white', 
                                     font=("Arial", 12, "bold"),
                                     width=15, height=2, relief=tk.RAISED)
        self.start_button.pack(side=tk.LEFT, padx=5)
        
        self.stop_button = tk.Button(button_frame, text="⏹️ Stop Listening", 
                                    command=self.stop_listening,
                                    bg='#dc3545', fg='white', 
                                    font=("Arial", 12, "bold"),
                                    width=15, height=2, relief=tk.RAISED)
        self.stop_button.pack(side=tk.LEFT, padx=5)
        
        # Quick actions frame
        quick_frame = tk.Frame(main_frame, bg='#1e1e1e')
        quick_frame.pack(fill=tk.X, pady=10)
        
        quick_label = tk.Label(quick_frame, text="Quick Actions:", 
                              font=("Arial", 12, "bold"), 
                              fg='#ffffff', bg='#1e1e1e')
        quick_label.pack(anchor=tk.W)
        
        quick_buttons_frame = tk.Frame(quick_frame, bg='#1e1e1e')
        quick_buttons_frame.pack(fill=tk.X, pady=5)
        
        quick_actions = [
            ("⏰ Time", self.get_time),
            ("📸 Screenshot", self.take_screenshot),
            ("📧 Check Email", self.check_email),
            ("🌐 Open Browser", lambda: self.open_application('chrome')),
            ("📝 Notepad", lambda: self.open_application('notepad'))
        ]
        
        for text, command in quick_actions:
            btn = tk.Button(quick_buttons_frame, text=text, command=command,
                           bg='#495057', fg='white', font=("Arial", 10),
                           width=12, height=1)
            btn.pack(side=tk.LEFT, padx=2)
        
        # Conversation display
        conv_frame = tk.Frame(main_frame, bg='#1e1e1e')
        conv_frame.pack(fill=tk.BOTH, expand=True, pady=10)
        
        conv_header = tk.Frame(conv_frame, bg='#1e1e1e')
        conv_header.pack(fill=tk.X)
        
        conv_label = tk.Label(conv_header, text="💬 Conversation Log:", 
                             font=("Arial", 12, "bold"), 
                             fg='#ffffff', bg='#1e1e1e')
        conv_label.pack(side=tk.LEFT)
        
        clear_button = tk.Button(conv_header, text="🗑️ Clear", 
                                command=self.clear_conversation,
                                bg='#6c757d', fg='white', font=("Arial", 8),
                                width=8)
        clear_button.pack(side=tk.RIGHT)
        
        self.conversation_text = scrolledtext.ScrolledText(conv_frame, 
                                                          height=12, 
                                                          bg='#2d2d2d', 
                                                          fg='#ffffff',
                                                          font=("Consolas", 10),
                                                          insertbackground='white')
        self.conversation_text.pack(fill=tk.BOTH, expand=True)
        
        # Command help
        help_frame = tk.Frame(main_frame, bg='#1e1e1e')
        help_frame.pack(fill=tk.X, pady=10)
        
        help_label = tk.Label(help_frame, text="🎯 Voice Commands:", 
                             font=("Arial", 12, "bold"), 
                             fg='#ffffff', bg='#1e1e1e')
        help_label.pack(anchor=tk.W)
        
        commands_text = """• "Jarvis" - Wake word to activate
• "What's the weather?" - Get current weather
• "What's the weather in [city]?" - Get weather for specific city
• "Open [application]" - Open applications (notepad, chrome, etc.)
• "Open [website]" - Open websites (youtube, linkedin, etc.)
• "Play [song name] on Spotify" - Search and play music
• "Play [video name] on YouTube" - Search and play videos
• "Volume up/down" - Control system volume
• "Mute" or "Unmute" - Toggle audio mute
• "Lock screen" - Lock your computer
• "Shutdown computer" - Turn off laptop (with confirmation)
• "Check my email" - Check recent emails
• "Take a screenshot" - Capture screen
• "What time is it?" - Get current time
• "System info" - Get system information
• "Goodbye" - Exit Jarvis"""
        
        help_text = tk.Text(help_frame, height=8, bg='#2d2d2d', fg='#ffffff',
                           font=("Consolas", 9))
        help_text.pack(fill=tk.X)
        help_text.insert(tk.END, commands_text)
        help_text.config(state=tk.DISABLED)

        # Mic diagnostics and test
        diag_frame = tk.Frame(main_frame, bg='#1e1e1e')
        diag_frame.pack(fill=tk.X, pady=6)
        mic_label = tk.Label(diag_frame, text=f"Mic device index: {getattr(config, 'MIC_DEVICE_INDEX', None)}",
                             font=("Arial", 9), fg='#bbbbbb', bg='#1e1e1e')
        mic_label.pack(side=tk.LEFT)
        test_btn = tk.Button(diag_frame, text="🔊 Test Mic", command=self.test_mic,
                             bg='#6c757d', fg='white', font=("Arial", 9), width=10)
        test_btn.pack(side=tk.RIGHT)

        # List microphones to console for user selection
        try:
            device_names = sr.Microphone.list_microphone_names()
            print("Available microphones:")
            for idx, name in enumerate(device_names):
                print(f"[{idx}] {name}")
        except Exception as e:
            print(f"Could not list microphones: {e}")

        # Sensitivity controls
        sens_frame = tk.Frame(main_frame, bg='#1e1e1e')
        sens_frame.pack(fill=tk.X, pady=6)
        sens_label = tk.Label(sens_frame, text="Sensitivity (energy threshold):", font=("Arial", 9), fg='#bbbbbb', bg='#1e1e1e')
        sens_label.pack(side=tk.LEFT)
        self.sens_value_var = tk.StringVar()
        self.sens_value_var.set(str(self.recognizer.energy_threshold))
        sens_value_label = tk.Label(sens_frame, textvariable=self.sens_value_var, font=("Arial", 9, "bold"), fg='#ffffff', bg='#1e1e1e')
        sens_value_label.pack(side=tk.RIGHT)
        self.sens_slider = tk.Scale(sens_frame, from_=50, to=1000, orient=tk.HORIZONTAL, length=300,
                                    command=self.on_sensitivity_change, bg='#1e1e1e', fg='#ffffff', troughcolor='#444444')
        self.sens_slider.set(self.recognizer.energy_threshold)
        self.sens_slider.pack(side=tk.RIGHT, padx=6)

        recal_frame = tk.Frame(main_frame, bg='#1e1e1e')
        recal_frame.pack(fill=tk.X, pady=4)
        recal_btn = tk.Button(recal_frame, text="🛠️ Recalibrate Ambient Noise", command=self.recalibrate_noise,
                              bg='#6c757d', fg='white', font=("Arial", 9))
        recal_btn.pack(anchor=tk.W)
    
    def speak(self, text):
        """Convert text to speech with timestamp"""
        timestamp = datetime.datetime.now().strftime("%H:%M:%S")
        print(f"[{timestamp}] Jarvis: {text}")
        self.conversation_text.insert(tk.END, f"[{timestamp}] Jarvis: {text}\n")
        self.conversation_text.see(tk.END)
        self.engine.say(text)
        self.engine.runAndWait()

    def test_mic(self):
        """Quick mic test to ensure audio is being captured and transcribed."""
        try:
            self.speak("Testing microphone. Please say something now.")
            sample = self.listen(timeout=5, phrase_time_limit=4)
            if sample:
                self.speak(f"I heard: {sample}")
            else:
                self.speak("I did not catch anything. Try changing MIC_DEVICE_INDEX in config.py or increase mic volume.")
        except Exception as e:
            self.speak(f"Mic test failed: {e}")

    def on_sensitivity_change(self, value):
        try:
            value_int = int(float(value))
            self.recognizer.energy_threshold = value_int
            self.sens_value_var.set(str(value_int))
        except Exception:
            pass

    def recalibrate_noise(self):
        try:
            duration = getattr(config, 'SENSITIVITY', {}).get('adjust_duration_seconds', 1.0)
            self.speak("Recalibrating for ambient noise. Please stay quiet.")
            with self.microphone as source:
                self.recognizer.adjust_for_ambient_noise(source, duration=duration)
            # Update slider and label to new threshold
            self.sens_slider.set(self.recognizer.energy_threshold)
            self.sens_value_var.set(str(int(self.recognizer.energy_threshold)))
            self.speak("Calibration complete.")
        except Exception as e:
            self.speak(f"Calibration failed: {e}")
    
    def listen(self, timeout: float = 5, phrase_time_limit: float = 7):
        """Listen for voice input with configurable timeouts"""
        try:
            with self.microphone as source:
                audio = self.recognizer.listen(source, timeout=timeout, phrase_time_limit=phrase_time_limit)
            
            text = self.recognizer.recognize_google(audio).lower()
            timestamp = datetime.datetime.now().strftime("%H:%M:%S")
            print(f"[{timestamp}] You: {text}")
            self.conversation_text.insert(tk.END, f"[{timestamp}] You: {text}\n")
            self.conversation_text.see(tk.END)
            return text
        except sr.WaitTimeoutError:
            return None
        except sr.UnknownValueError:
            return None
        except sr.RequestError:
            self.speak("Sorry, there was an error with the speech recognition service.")
            return None
    
    def ask_llm(self, prompt: str):
        """Route LLM call to selected provider (OpenRouter or DeepSeek)."""
        if self.llm_provider == 'openrouter':
            if not self.api_key:
                return "OpenRouter API key not set. Set OPENROUTER_API_KEY and restart Jarvis."
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json"
            }
            if getattr(self, 'or_referer', ''):
                headers["HTTP-Referer"] = self.or_referer
            if getattr(self, 'or_title', ''):
                headers["X-Title"] = self.or_title
            body = {
                "model": self.model,
                "messages": [
                    {"role": "system", "content": "You are Jarvis, a helpful AI assistant. Provide concise and accurate answers."},
                    {"role": "user", "content": prompt}
                ],
                "max_tokens": getattr(config, 'OPENROUTER_MAX_TOKENS', 800),
                "temperature": getattr(config, 'OPENROUTER_TEMPERATURE', 0.7)
            }
            try:
                r = requests.post(self.api_url, headers=headers, data=json.dumps(body), timeout=15)
                if r.status_code == 200:
                    data = r.json()
                    return data['choices'][0]['message']['content']
                elif r.status_code == 401:
                    return "Authentication failed with OpenRouter. Set a valid OPENROUTER_API_KEY and restart Jarvis."
                elif r.status_code == 402:
                    return "Your OpenRouter credits are insufficient or max_tokens is too high. Lower OPENROUTER_MAX_TOKENS in config.py or add credits at openrouter.ai."
                else:
                    return f"Error: {r.status_code} - {r.text}"
            except requests.exceptions.Timeout:
                return "LLM request timed out. Please try again."
            except Exception as e:
                return f"Error calling OpenRouter: {str(e)}"
        else:
            # DeepSeek path (existing)
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json"
            }
            data = {
                "model": self.model,
                "messages": [
                    {"role": "system", "content": "You are Jarvis, a helpful AI assistant. Provide concise and accurate answers."},
                    {"role": "user", "content": prompt}
                ],
                "max_tokens": 500,
                "temperature": 0.7
            }
            try:
                response = requests.post(self.api_url, headers=headers, json=data, timeout=10)
                if response.status_code == 200:
                    result = response.json()
                    return result['choices'][0]['message']['content']
                elif response.status_code == 401:
                    return "Authentication failed with DeepSeek. Please set a valid DEEPSEEK_API_KEY in your environment or update it in config.py, then restart Jarvis."
                else:
                    return f"Error: {response.status_code} - {response.text}"
            except requests.exceptions.Timeout:
                return "LLM request timed out. Please try again."
            except requests.exceptions.RequestException as e:
                return f"Error connecting to provider: {str(e)}"
    
    def get_system_info(self):
        """Get system information"""
        cpu_percent = psutil.cpu_percent()
        memory = psutil.virtual_memory()
        disk = psutil.disk_usage('/')
        
        info = f"CPU Usage: {cpu_percent}%\n"
        info += f"Memory: {memory.percent}% used ({memory.used // (1024**3)}GB / {memory.total // (1024**3)}GB)\n"
        info += f"Disk: {disk.percent}% used ({disk.used // (1024**3)}GB / {disk.total // (1024**3)}GB)"
        
        return info
    
    def check_email(self):
        """Check recent emails"""
        try:
            # This is a basic implementation - you'll need to configure your email settings
            self.speak("Email functionality requires proper configuration. Please set up your email credentials in the config file.")
            return True
        except Exception as e:
            self.speak(f"Error checking email: {str(e)}")
            return True
    
    def get_time(self):
        """Get current time"""
        current_time = datetime.datetime.now().strftime("%I:%M %p on %A, %B %d, %Y")
        self.speak(f"The current time is {current_time}")
        return True
    
    def get_weather(self, city=None):
        """Get current weather information for a specified city."""
        try:
            if not city:
                city = config.WEATHER_CONFIG['default_city']
            
            params = {
                'q': city,
                'appid': config.WEATHER_CONFIG['api_key'],
                'units': config.WEATHER_CONFIG['units']
            }
            
            response = requests.get(
                config.WEATHER_CONFIG['base_url'], 
                params=params
            )
            
            if response.status_code == 200:
                data = response.json()
                weather_info = {
                    'description': data['weather'][0]['description'].capitalize(),
                    'temperature': round(data['main']['temp']),
                    'feels_like': round(data['main']['feels_like']),
                    'humidity': data['main']['humidity'],
                    'wind_speed': data['wind']['speed']
                }
                
                weather_text = (
                    f"Current weather in {city}:\n"
                    f"Condition: {weather_info['description']}\n"
                    f"Temperature: {weather_info['temperature']}°C\n"
                    f"Feels like: {weather_info['feels_like']}°C\n"
                    f"Humidity: {weather_info['humidity']}%\n"
                    f"Wind Speed: {weather_info['wind_speed']} m/s"
                )
                self.speak(weather_text)
                return True
            else:
                self.speak("Sorry, I couldn't fetch the weather information.")
                return True
                
        except Exception as e:
            self.speak(f"Error getting weather data: {str(e)}")
            return True
    
    def take_screenshot(self):
        """Take a screenshot"""
        try:
            # Create screenshots directory if it doesn't exist
            os.makedirs(config.SCREENSHOT_SETTINGS['save_directory'], exist_ok=True)
            
            screenshot = pyautogui.screenshot()
            filename = f"screenshot_{datetime.datetime.now().strftime('%Y%m%d_%H%M%S')}.{config.SCREENSHOT_SETTINGS['format']}"
            filepath = os.path.join(config.SCREENSHOT_SETTINGS['save_directory'], filename)
            screenshot.save(filepath)
            self.speak(f"Screenshot saved as {filename}")
            return True
        except Exception as e:
            self.speak(f"Error taking screenshot: {str(e)}")
            return True
    
    def find_application_path(self, app_name):
        """Find the full path of an application"""
        app_name = app_name.lower()
        
        # First check if it's in our predefined applications
        if app_name in config.APPLICATIONS:
            path = config.APPLICATIONS[app_name]
            # Expand any environment variables in the path
            expanded_path = os.path.expandvars(path)
            if os.path.exists(expanded_path):
                return expanded_path
                
        # Check alternate paths (like chrome-alt)
        alt_name = f"{app_name}-alt"
        if alt_name in config.APPLICATIONS:
            path = config.APPLICATIONS[alt_name]
            expanded_path = os.path.expandvars(path)
            if os.path.exists(expanded_path):
                return expanded_path
        
        # If not found, search in common program directories
        possible_exes = [f"{app_name}.exe"]
        
        # Expand environment variables in program dirs
        expanded_dirs = [os.path.expandvars(dir_path) for dir_path in config.PROGRAM_DIRS]
        
        for program_dir in expanded_dirs:
            if not os.path.exists(program_dir):
                continue
                
            # Walk through the directory
            for root, dirs, files in os.walk(program_dir):
                for file in files:
                    if file.lower() in possible_exes:
                        full_path = os.path.join(root, file)
                        if os.path.exists(full_path):
                            return full_path
        
        return None

    def open_application(self, app_name):
        """Open specified application with enhanced search capabilities"""
        app_name = app_name.lower().strip()
        
        try:
            # Find the application path
            app_path = self.find_application_path(app_name)
            
            if app_path:
                # For the Windows Settings app
                if app_path == 'ms-settings:':
                    os.system('start ms-settings:')
                else:
                    subprocess.Popen(app_path)
                self.speak(f"Opening {app_name}")
            else:
                self.speak(f"I couldn't find {app_name}. Please make sure it's installed and try again.")
            return True
            
        except Exception as e:
            self.speak(f"I encountered an error while trying to open {app_name}: {str(e)}")
            return True
    
    def play_on_spotify(self, query):
        """Search and play music on Spotify"""
        try:
            # Encode the search query for URL
            encoded_query = urllib.parse.quote(query)
            # Use web player URL directly as it's more reliable
            web_url = f"https://open.spotify.com/search/{encoded_query}"
            webbrowser.open(web_url)
            self.speak(f"Searching for {query} on Spotify")
            return True
        except Exception as e:
            print(f"Error opening Spotify: {e}")
            self.speak("Sorry, I had trouble opening Spotify")
            return False

    def play_on_youtube(self, query):
        """Search and play video on YouTube"""
        # Encode the search query for URL
        encoded_query = urllib.parse.quote(query)
        # Create YouTube search URL
        youtube_url = f"https://www.youtube.com/results?search_query={encoded_query}"
        
        webbrowser.open(youtube_url)
        self.speak(f"Searching for {query} on YouTube")
        return True

    def open_website(self, site_name):
        """Open a website in the default browser"""
        site_name = site_name.lower().strip()
        
        # Check if it's in our predefined websites
        if site_name in config.WEBSITES:
            url = config.WEBSITES[site_name]
            webbrowser.open(url)
            self.speak(f"Opening {site_name}")
            return True
            
        # Handle direct URLs
        elif site_name.startswith(('http://', 'https://', 'www.')):
            if not site_name.startswith(('http://', 'https://')):
                site_name = 'https://' + site_name
            webbrowser.open(site_name)
            self.speak(f"Opening {site_name}")
            return True
            
        # Handle common domain extensions
        else:
            url = f"https://www.{site_name}.com"
            webbrowser.open(url)
            self.speak(f"Opening {site_name}")
            return True

    def execute_command(self, command):
        """Execute system commands with enhanced functionality"""
        command = command.lower()
        
        # System info
        if 'system info' in command or 'system information' in command:
            info = self.get_system_info()
            self.speak(f"Here's your system information: {info}")
            return True
        
        # Time
        elif 'time' in command:
            return self.get_time()
            
        # Weather
        elif 'weather' in command:
            # Check if a specific city is mentioned
            words = command.split()
            if 'in' in words:
                try:
                    city_index = words.index('in') + 1
                    city = ' '.join(words[city_index:])
                    return self.get_weather(city)
                except:
                    return self.get_weather()
            else:
                return self.get_weather()
        
        # Screenshot
        elif 'screenshot' in command or 'take a picture' in command:
            return self.take_screenshot()
        
        # Email
        elif 'email' in command or 'mail' in command:
            return self.check_email()
        
        # System controls
        elif 'volume' in command or 'sound' in command or 'mute' in command:
            if 'up' in command or 'increase' in command:
                pyautogui.press('volumeup', presses=5)
                self.speak("Volume increased")
                return True
            elif 'down' in command or 'decrease' in command:
                pyautogui.press('volumedown', presses=5)
                self.speak("Volume decreased")
                return True
            elif 'mute' in command or 'silent' in command or 'quiet' in command:
                pyautogui.press('volumemute')
                self.speak("Audio muted")
                return True
            elif 'unmute' in command:
                pyautogui.press('volumemute')
                self.speak("Audio unmuted")
                return True
                
        # Media controls
        elif 'play' in command or 'pause' in command:
            pyautogui.press('playpause')
            return True
        elif 'next' in command:
            pyautogui.press('nexttrack')
            return True
        elif 'previous' in command:
            pyautogui.press('prevtrack')
            return True
            
        # Screen lock
        elif 'lock' in command and 'screen' in command:
            ctypes.windll.user32.LockWorkStation()
            self.speak("Screen locked")
            return True
            
        # Shutdown commands with confirmation
        elif any(word in command for word in ['shutdown', 'turn off', 'power off']):
            self.awaiting_shutdown_confirmation = True
            self.speak("Are you sure you want to shutdown your computer? Say yes to confirm or no to cancel.")
            return True
        
        # Open applications or websites
        elif 'open' in command or 'start' in command or 'launch' in command:
            words = command.split()
            try:
                # Find the index of 'open', 'start', or 'launch'
                action_index = -1
                for action in ['open', 'start', 'launch']:
                    if action in words:
                        action_index = words.index(action)
                        break
                
                if action_index >= 0 and action_index < len(words) - 1:
                    # Get everything after the action word
                    target = ' '.join(words[action_index + 1:])
                    # Remove common words and clean up
                    target = target.replace('please', '').replace('for me', '').strip()
                    
                    # Check if it's a website command
                    if any(site in target for site in ['website', '.com', '.org', '.net', 'www']):
                        # Extract the website name
                        site_name = target.replace('website', '').replace('www.', '').strip()
                        return self.open_website(site_name)
                    
                    # First try to find it in websites
                    if target in config.WEBSITES:
                        return self.open_website(target)
                        
                    # If not a website, try as application
                    return self.open_application(target)
            except Exception as e:
                print(f"Error processing command: {e}")
                pass
            
            self.speak("Please specify what you would like me to open")
            return True
        
        # Goodbye
        elif 'goodbye' in command or 'exit' in command or 'quit' in command:
            self.speak("Goodbye! Have a great day!")
            self.stop_listening()
            return True
        
        return False
    
    def clear_conversation(self):
        """Clear the conversation log"""
        self.conversation_text.delete(1.0, tk.END)
    
    def process_voice_input(self):
        """Main voice processing loop with enhanced error handling"""
        while self.is_listening:
            try:
                text = self.listen()
                if text:
                    # Handle pending shutdown confirmation first
                    if self.awaiting_shutdown_confirmation:
                        if any(x in text for x in ['yes', 'confirm', 'do it', 'please do']):
                            self.awaiting_shutdown_confirmation = False
                            self.speak("Shutting down now.")
                            self.perform_shutdown()
                            continue
                        elif any(x in text for x in ['no', 'cancel', 'stop', 'not now']):
                            self.awaiting_shutdown_confirmation = False
                            self.speak("Shutdown cancelled.")
                            continue
                        # If neither yes nor no, prompt once more
                        else:
                            self.speak("Please say yes to confirm or no to cancel.")
                            continue
                    # Wake word handling: inline or follow-up
                    if self.wake_word in text:
                        remainder = text.replace(self.wake_word, '').strip()
                        if remainder:
                            # Process the command following the wake word
                            if self.execute_command(remainder):
                                continue
                            response = self.ask_llm(remainder)
                            self.speak(response)
                            continue
                        # No remainder; prompt and capture next phrase quickly
                        self.speak("Yes, I'm listening.")
                        followup = self.listen(timeout=3, phrase_time_limit=4)
                        if followup:
                            if self.execute_command(followup):
                                continue
                            response = self.ask_llm(followup)
                            self.speak(response)
                        continue
                    
        # Handle music and video commands first
        if 'play' in text:
            if 'spotify' in text.lower():
                # Extract the song/artist name
                query = text.lower().replace('play', '').replace('on spotify', '').replace('in spotify', '').strip()
                self.play_on_spotify(query)
                continue
            elif 'youtube' in text.lower():
                # Extract the video name
                query = text.lower().replace('play', '').replace('on youtube', '').replace('in youtube', '').strip()
                self.play_on_youtube(query)
                continue

        # Execute system commands
        if self.execute_command(text):
            continue
        
        # Ask LLM for general questions
        response = self.ask_llm(text)
        self.speak(response)            except Exception as e:
                print(f"Error in voice processing: {e}")
                continue

    def perform_shutdown(self):
        """Trigger system shutdown (Windows)."""
        try:
            # Immediate shutdown
            os.system("shutdown /s /t 0")
        except Exception as e:
            self.speak(f"Failed to shutdown: {e}")
    
    def start_listening(self):
        """Start voice recognition"""
        if not self.is_listening:
            self.is_listening = True
            self.status_label.config(text="Status: Listening... 🎤", fg='#00ff00')
            self.start_button.config(state=tk.DISABLED)
            self.stop_button.config(state=tk.NORMAL)
            
            # Start voice processing in a separate thread
            self.voice_thread = threading.Thread(target=self.process_voice_input)
            self.voice_thread.daemon = True
            self.voice_thread.start()
            
            self.speak("Jarvis is now listening. Say 'Jarvis' to activate me.")
    
    def stop_listening(self):
        """Stop voice recognition"""
        self.is_listening = False
        self.status_label.config(text="Status: Stopped ⏹️", fg='#ff0000')
        self.start_button.config(state=tk.NORMAL)
        self.stop_button.config(state=tk.DISABLED)
        self.speak("Voice recognition stopped.")
    
    def run(self):
        """Start the Jarvis AI application"""
        self.root.protocol("WM_DELETE_WINDOW", self.on_closing)
        self.root.mainloop()
    
    def on_closing(self):
        """Handle application closing"""
        self.stop_listening()
        self.root.destroy()

if __name__ == "__main__":
    jarvis = JarvisEnhanced()
    jarvis.run()
