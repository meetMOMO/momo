package com.meetmomo.bluetooth

import expo.modules.kotlin.exception.CodedException

class Unavailable(why: String, cause: Throwable? = null) : CodedException(why, cause)
