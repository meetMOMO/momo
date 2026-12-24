package com.meetmomo.voice

import expo.modules.kotlin.exception.CodedException

class Unavailable(cause: Throwable? = null) : CodedException("The microphone cannot be opened", cause)
