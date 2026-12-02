# Isolated Load Testing Toolkit (`loadtest/`)

यह फ़ोल्डर मुख्य प्रोजेक्ट कोड से पूरी तरह अलग है। जब फाइनल प्रोडक्शन पर जाना हो, तो आप बस पूरा `loadtest/` फ़ोल्डर डिलीट कर सकते हैं — मुख्य एप्लिकेशन में एक भी लाइन नहीं बदलेगी।

## 1. लोड टेस्ट कैसे चलाएँ (IP Simulation के साथ)

- **100 रजिस्ट्रेशन (20 समानांतर):**
  ```bash
  node loadtest/run-load-test.mjs --count 100 --concurrency 20 --url http://127.0.0.1:3030
  ```
- **1,000 रजिस्ट्रेशन (50 समानांतर):**
  ```bash
  node loadtest/run-load-test.mjs --count 1000 --concurrency 50 --url http://127.0.0.1:3030
  ```
- **10,000 रजिस्ट्रेशन (100 समानांतर) स्टेजिंग सर्वर पर:**
  ```bash
  node loadtest/run-load-test.mjs --count 10000 --concurrency 100 --url https://172.22.33.165 --insecure
  ```

## 2. टेस्ट डेटा साफ करने के लिए (Cleanup)
टेस्ट के बाद सिर्फ लोड-टेस्ट वाले डमी रिकॉर्ड (जो `LOAD_TEST` टैग से बने हैं) हटाने के लिए:
```bash
node loadtest/cleanup-load-test.mjs
```

## 3. फाइनल प्रोडक्शन से पहले हटाने के लिए
```bash
rm -rf loadtest
```
