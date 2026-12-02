---
title: "The Plan: 3D-Printed Submersible"
description: "Motivation to start my 5-ATM 3D-printed submersible drone"
pubDate: 2026-12-02
location: "West Lafayette, IN"
tags: ["3d-printing", "robotics", "hardware", "engineering"]
draft: false
---

I've had a project idea in the back of my mind for a while now, and I've been delaying it. So much so that I initially wrote this blog post in September and I'm only publishing it now.
To motivate myself, I'm writing this blog laying out the project, goal, and requirements. This way, I'll look like a fool if I don't actually follow through.

Idea: 3D-Printed Submersible Drone

I want to build a submersible that uses as much 3D printing as possible so that it can be accessible and open-source.

Non-Negotiable Requirements: rated for 5 ATM (50 metres) and 3D-Printed

The challenges here are multi-fold. First, how do I make a 3D printed object watertight without needing epoxy or resin everywhere? What motor design should I use; standard epoxied motors, or magnetic coupling? How do I not pollute the ocean with plastics? And how do I deal with the thermals?

For it to be watertight, I was thinking thicker walls because hopefully the water won't penetrate through all the wall?
It has to be strong and also viewable underwater, I don't want divers running into it and I want to be able to go fetch it if it stops running, so it should be visible. So I was thinking PETG (possibly Carbon Fibre reinforced), and Yellow, like the Yellow Submarine.

Regarding the motor design. I could do standard motors, but then I'd have to clean the drone after using or if sand touches. But magnetic coupling allows the motor to be inside a sealed enclosure, but then I have to deal with thermals and the friction, also it's more expensive.

I'm trying to have everything printed on my Prusa Core ONE+ because that's what I own and it has a reasonably large build plate.

There's obviously more to consider here, but that's the basic gist of it.

## Things I Still Need to Figure Out

Beyond the hull and the motors, there are a few other big design hurdles I need to sort out before I start printing full-scale parts:

- **Signal & Control:** Radio signals (Wi-Fi, 2.4GHz RC) basically die within a few centimetres of water. I'll probably need a thin tether carrying RS-485 or Ethernet so I can steer it and get video back up to the surface.
- **Buoyancy & Ballast:** I really don't want this thing sinking straight to the bottom if something cuts out. I'm aiming for slightly positive buoyancy with ballast weights so it naturally floats back up if power dies.
- **Heat Management:** Trapping ESCs and batteries inside an airtight, insulated plastic tube is a recipe for overheating. I'm looking into using an aluminium end cap or plate that can act as a heatsink directly against the cold water.

I'm probably way out of my depth with this, but we'll see.
