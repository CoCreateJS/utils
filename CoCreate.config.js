module.exports = {
    "organizationId": "",
    "key": "",
    "host": "",
    "sources": [
        {
            "array": "files",
            "object": {
                "name": "index.html",
                "path": "/docs/utils",
                "pathname": "/docs/utils/index.html",
                "src": "{{./docs/index.html}}",
                "host": [
                    "*"
                ],
                "directory": "utils",
                "content-type": "{{content-type}}",
                "public": "true"
            }
        }
    ]
};